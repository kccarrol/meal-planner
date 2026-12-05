// Making a week's plan from the database and saving it (PLAN §4, M5a). The search runs in a Web Worker (worker.ts)
// so the screen stays responsive; where workers aren't available (tests), it runs in place.
import type { MealPlannerDB } from '../data/db';
import type { Id, ISODate, MealPlan, PlannedMeal, ShoppingItem, Weekday, WeekPrefs } from '../data/schema';
import { newId } from '../data/ids';
import { addDays, weekStart, weekdayOf } from '../domain/dates';
import { withSettingsDefaults } from './defaults';
import { isUsualWeek, planDays, planLastDay, WEEK_DAYS } from './weekPrefs';
import { plan, type LunchOverride, type Option, type PlannerInput, type PlanResult } from './engine';

export interface PlanOptions {
  startDate: ISODate;
  seed?: number;
  /** Meals to keep (PLAN-7), by slot key. */
  locked?: PlannedMeal[];
  lunchOverrides?: Record<ISODate, LunchOverride>;
  tightWeek?: boolean;
  /** This week's answers from the walkthrough (PLAN-25). */
  week?: WeekPrefs;
  /** Vegetables and fruit chosen on the meal sheet, by slot key and line (see chosenSwapsOf). */
  chosenSwaps?: Record<string, Record<string, string>>;
  timeBudgetMs?: number;
}

/** Everything the planner needs, read from the database in one transaction. Throws before first-run setup. */
export async function buildPlannerInput(db: MealPlannerDB, o: PlanOptions): Promise<PlannerInput> {
  return db.transaction('r', [db.settings, db.ingredients, db.recipes, db.recipeIngredients, db.inventoryLots, db.prices,
    db.stores, db.ratings, db.mealPlans, db.plannedMeals], async () => {
    const row = await db.settings.get('settings');
    if (!row) throw new Error('Finish setup before making a plan.');
    const [ingredients, recipes, recipeIngredients, inventory, prices, stores, ratings] = await Promise.all([
      db.ingredients.toArray(), db.recipes.toArray(), db.recipeIngredients.toArray(), db.inventoryLots.toArray(),
      db.prices.toArray(), db.stores.orderBy('sortOrder').toArray(), db.ratings.toArray()
    ]);
    // the last week of dinners before this plan (from the plan before it, however long), so this one leans away from them
    const before = (await db.mealPlans.where('startDate').below(o.startDate).toArray()).sort((a, b) => b.startDate.localeCompare(a.startDate));
    const lastWeek = before.find((p) => p.status !== 'draft') ?? before[0];
    const weekBefore = addDays(o.startDate, -7);
    const lastWeekDinners = lastWeek
      ? (await db.plannedMeals.where('planId').equals(lastWeek.id).toArray())
        .filter((m) => m.slot === 'dinner' && m.recipeId && m.date >= weekBefore).map((m) => m.recipeId!)
      : [];
    return {
      startDate: o.startDate,
      seed: o.seed ?? Math.floor(Math.random() * 2 ** 31),
      settings: tightSettings(withSettingsDefaults(row.value), o.tightWeek),
      ingredients, recipes, recipeIngredients,
      inventory: inventory.filter((l) => l.qtyBase > 0 || l.status !== undefined),
      prices, stores: stores.length ? stores : [{ id: 'store', name: 'Store', sortOrder: 0 }], ratings,
      locked: lockedOptions(o.locked ?? []),
      ...(o.chosenSwaps && Object.keys(o.chosenSwaps).length ? { chosenSwaps: o.chosenSwaps } : {}),
      lunchOverrides: o.lunchOverrides ?? {},
      ...(isUsualWeek(o.week) ? {} : { week: o.week }),
      lastWeekDinners,
      timeBudgetMs: o.timeBudgetMs ?? 2000
    };
  });
}

/** A tight week sets the carryover factor to 0 for this plan only: no credit for food that outlasts the week. */
function tightSettings<T extends { pantryCarryoverFactor: number }>(s: T, tight?: boolean): T {
  return tight ? { ...s, pantryCarryoverFactor: 0 } : s;
}

/** A saved plan as the planner's slot → option map. */
export function assignmentOf(meals: PlannedMeal[]): Record<string, Option> {
  const slotOf = new Map(meals.map((m) => [m.id, m.slotKey]));
  const out: Record<string, Option> = {};
  for (const m of meals) {
    if (m.kind === 'recipe' && m.recipeId) out[m.slotKey] = { type: 'recipe', recipeId: m.recipeId };
    else if (m.kind === 'leftover' && m.leftoverOfMealId && slotOf.has(m.leftoverOfMealId)) {
      out[m.slotKey] = { type: 'leftover', fromSlot: slotOf.get(m.leftoverOfMealId)! };
    }
  }
  return out;
}

/**
 * The vegetables and fruit the household chose on the meal sheet, for re-planning: slot key → line id → ingredient.
 * A choice belongs to its recipe's line, so it simply doesn't apply if another dish ends up in the slot.
 */
export function chosenSwapsOf(meals: PlannedMeal[]): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const m of meals) for (const x of m.swaps ?? []) if (x.chosen) (out[m.slotKey] ??= {})[x.lineId] = x.ingredientId;
  return out;
}

/** Kept meals as the planner's slot → option map. A kept leftover also keeps the meal it came from. */
export function lockedOptions(meals: PlannedMeal[]): Record<string, Option> {
  const all = assignmentOf(meals);
  const byId = new Map(meals.map((m) => [m.id, m]));
  const out: Record<string, Option> = {};
  for (const m of meals) {
    if (!m.locked || !all[m.slotKey]) continue;
    out[m.slotKey] = all[m.slotKey]!;
    for (let src = m.leftoverOfMealId ? byId.get(m.leftoverOfMealId) : undefined; src; src = src.leftoverOfMealId ? byId.get(src.leftoverOfMealId) : undefined) {
      if (all[src.slotKey]) out[src.slotKey] = all[src.slotKey]!;
    }
  }
  return out;
}

export interface PlanRecords { plan: MealPlan; meals: PlannedMeal[]; shopping: ShoppingItem[] }

/** Turns the planner's result into database rows. Pure, so it is tested without a database. */
export function toRecords(
  input: PlannerInput, result: PlanResult, planId: Id = newId(), extra: Partial<MealPlan> = {}, kept?: Set<string>
): PlanRecords {
  const e = result.evaluation;
  const idOf = new Map(result.meals.map((m) => [m.slot.key, newId()]));
  const lockedKeys = kept ?? new Set(Object.keys(input.locked ?? {}));
  const meals: PlannedMeal[] = result.meals.map((m) => ({
    id: idOf.get(m.slot.key)!, planId, slotKey: m.slot.key,
    date: m.slot.date, slot: m.slot.mealType, group: m.slot.group,
    ...(m.slot.smoothie ? { smoothie: true } : {}), ...(m.slot.daycare ? { daycare: true } : {}), ...(m.slot.packed ? { packed: true } : {}),
    kind: m.option.type === 'recipe' ? 'recipe' : 'leftover',
    recipeId: m.recipeId,
    ...(m.option.type === 'leftover' ? { leftoverOfMealId: idOf.get(m.option.fromSlot) } : {}),
    ...(m.option.type === 'cooked' && m.option.mealId ? { leftoverOfMealId: m.option.mealId } : {}),
    servings: m.servings,
    portions: m.portions,
    ...(m.side ? { side: { ingredientId: m.side.ingredientId, qtyBase: m.side.qtyBase } } : {}),
    ...(e.vegSides.has(m.slot.key) ? { vegSideGrams: e.vegSides.get(m.slot.key) } : {}),
    ...(m.swaps ? { swaps: m.swaps.map((x) => ({ lineId: x.lineId, ingredientId: x.ingredientId, qtyBase: x.qtyBase, ...(x.chosen ? { chosen: true } : {}) })) } : {}),
    ...(m.prepNotes.length ? { prepNotes: m.prepNotes } : {}),
    locked: lockedKeys.has(m.slot.key),
    outcome: 'planned',
    explanation: m.explanation
  }));
  const shopping: ShoppingItem[] = e.shopping.map((l) => ({
    id: newId(), planId, ingredientId: l.ingredientId, storeId: l.storeId, qtyBase: l.qtyBase,
    packages: l.packages, estCents: l.cashCents, state: 'open', isExtra: false
  }));
  const healthAvg = e.dayScores.length ? e.dayScores.reduce((a, b) => a + b, 0) / e.dayScores.length : 0;
  const plan: MealPlan = {
    id: planId, startDate: input.startDate, shoppingDate: input.startDate, status: 'draft', seed: input.seed,
    overrides: input.lunchOverrides ?? {},
    ...(input.week ? { week: input.week } : {}),
    totals: {
      cashCents: e.cashCents, trueCostCents: e.trueCostCents, pantryUsedCents: e.pantryValueUsedCents, creditCents: e.creditCents,
      wastePenaltyCents: e.wastePenaltyCents, healthPenaltyCents: e.healthPenaltyCents, healthAvg, score: e.score
    },
    warnings: e.warnings,
    blockingRules: e.violations.map((v) => v.message),
    createdAt: new Date().toISOString(),
    ...extra
  };
  return { plan, meals, shopping };
}

/** Saves a plan, replacing the week's earlier plan: a week has one plan. */
export async function savePlan(db: MealPlannerDB, r: PlanRecords): Promise<void> {
  await db.transaction('rw', [db.mealPlans, db.plannedMeals, db.shoppingItems], async () => {
    const old = await db.mealPlans.where('startDate').equals(r.plan.startDate).toArray();
    for (const d of old) {
      await db.plannedMeals.where('planId').equals(d.id).delete();
      await db.shoppingItems.where('planId').equals(d.id).delete();
      await db.mealPlans.delete(d.id);
    }
    await db.mealPlans.add(r.plan);
    await db.plannedMeals.bulkAdd(r.meals);
    await db.shoppingItems.bulkAdd(r.shopping);
  });
}

/** Runs the planner: in a Web Worker when the browser has them, otherwise in place. */
export function runPlanner(input: PlannerInput): Promise<PlanResult> {
  if (typeof Worker === 'undefined') return Promise.resolve(plan(input));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<{ ok: true; result: PlanResult } | { ok: false; error: string }>) => {
      worker.terminate();
      if (ev.data.ok) resolve(ev.data.result); else reject(new Error(ev.data.error));
    };
    worker.onerror = (ev) => { worker.terminate(); reject(new Error(ev.message || 'The planner stopped unexpectedly.')); };
    const { now: _now, ...cloneable } = input;    // functions can't be sent to a worker
    worker.postMessage(cloneable);
  });
}

/** Makes this week's plan from the database and saves it as a draft. */
export async function generatePlan(db: MealPlannerDB, o: PlanOptions): Promise<{ records: PlanRecords; result: PlanResult }> {
  const input = await buildPlannerInput(db, o);
  const result = await runPlanner(input);
  const records = toRecords(input, result, newId(), o.tightWeek ? { tightWeek: true } : {});
  await savePlan(db, records);
  return { records, result };
}

/** The plan for a week: the active one if there is one, else the latest draft. */
export async function planForWeek(db: MealPlannerDB, startDate: ISODate): Promise<PlanRecords | undefined> {
  const plans = await db.mealPlans.where('startDate').equals(startDate).toArray();
  const p = plans.find((x) => x.status === 'active') ?? plans.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0];
  if (!p) return undefined;
  const [meals, shopping] = await Promise.all([
    db.plannedMeals.where('planId').equals(p.id).toArray(),
    db.shoppingItems.where('planId').equals(p.id).toArray()
  ]);
  return { plan: p, meals, shopping };
}

export async function loadPlan(db: MealPlannerDB, planId: Id): Promise<PlanRecords> {
  const p = await db.mealPlans.get(planId);
  if (!p) throw new Error('That plan is gone. Make a new one.');
  const [meals, shopping] = await Promise.all([
    db.plannedMeals.where('planId').equals(planId).toArray(), db.shoppingItems.where('planId').equals(planId).toArray()
  ]);
  return { plan: p, meals, shopping };
}

/**
 * The plans around today, whatever their length: `now` covers today; `upcoming` is the next to start after today.
 * A date with several plans uses the active one, else its latest draft (as `planForWeek`).
 */
export async function plansAround(db: MealPlannerDB, today: ISODate): Promise<{ now?: PlanRecords; upcoming?: PlanRecords; latest?: MealPlan }> {
  const all = await db.mealPlans.toArray();
  const byStart = new Map<ISODate, MealPlan>();
  for (const p of all.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))) {
    const had = byStart.get(p.startDate);
    if (!had || had.status !== 'active' || p.status === 'active') byStart.set(p.startDate, p);
  }
  const plans = [...byStart.values()].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const nowPlan = plans.filter((p) => p.startDate <= today && planLastDay(p) >= today).pop();
  const upcomingPlan = plans.find((p) => p.startDate > today);
  const records = async (p?: MealPlan) => (p ? loadPlan(db, p.id) : undefined);
  const latest = plans.filter((p) => p.status !== 'draft' || p.startDate <= today).reduce<MealPlan | undefined>(
    (m, p) => (!m || planLastDay(p) > planLastDay(m) ? p : m), undefined);
  return { now: await records(nowPlan), upcoming: await records(upcomingPlan), ...(latest ? { latest } : {}) };
}

/**
 * Where the next plan starts. Normally the shopping day (today, if it is one). A plan that runs past that day pushes
 * the next one to the day after it ends, and so does a plan longer than a week that ends around now: its end is the
 * household's next shopping trip.
 */
export function nextPlanStart(today: ISODate, shoppingDay: Weekday, latest?: MealPlan): ISODate {
  const base = weekdayOf(today) === shoppingDay ? today : addDays(weekStart(today, shoppingDay), 7);
  if (!latest) return base;
  const after = addDays(planLastDay(latest), 1);
  if (after > base) return after;
  if (planDays(latest.week) > WEEK_DAYS && after >= today) return after;
  return base;
}
