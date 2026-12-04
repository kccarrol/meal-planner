// Making a week's plan from the database and saving it (PLAN §4, M5a). The search runs in a Web Worker (worker.ts)
// so the screen stays responsive; where workers aren't available (tests), it runs in place.
import type { MealPlannerDB } from '../data/db';
import type { Id, ISODate, MealPlan, PlannedMeal, ShoppingItem } from '../data/schema';
import { addDays } from '../domain/dates';
import { withSettingsDefaults } from './defaults';
import { plan, planFixed, swapOptions, type LunchOverride, type Option, type PlannerInput, type PlanResult, type SwapOption } from './engine';

const newId = (): Id => globalThis.crypto.randomUUID();

export interface PlanOptions {
  startDate: ISODate;
  seed?: number;
  /** Meals to keep (PLAN-7), by slot key. */
  locked?: PlannedMeal[];
  lunchOverrides?: Record<ISODate, LunchOverride>;
  tightWeek?: boolean;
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
    // last week's dinners, so this week leans away from them
    const lastWeek = await db.mealPlans.where('startDate').equals(addDays(o.startDate, -7)).first();
    const lastWeekDinners = lastWeek
      ? (await db.plannedMeals.where('planId').equals(lastWeek.id).toArray()).filter((m) => m.slot === 'dinner' && m.recipeId).map((m) => m.recipeId!)
      : [];
    return {
      startDate: o.startDate,
      seed: o.seed ?? Math.floor(Math.random() * 2 ** 31),
      settings: tightSettings(withSettingsDefaults(row.value), o.tightWeek),
      ingredients, recipes, recipeIngredients,
      inventory: inventory.filter((l) => l.qtyBase > 0 || l.status !== undefined),
      prices, stores: stores.length ? stores : [{ id: 'store', name: 'Store', sortOrder: 0 }], ratings,
      locked: lockedOptions(o.locked ?? []),
      lunchOverrides: o.lunchOverrides ?? {},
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

/** Saves a plan, replacing the week's earlier plan (one plan per week until M6 tracks cooked meals). */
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

const optionsFor = (r: PlanRecords, locked: PlannedMeal[], over: Partial<PlanOptions> = {}): PlanOptions => ({
  startDate: r.plan.startDate, seed: r.plan.seed, lunchOverrides: r.plan.overrides, tightWeek: r.plan.tightWeek, locked, ...over
});

/** "Keep this" on or off (PLAN-7). */
export async function setKept(db: MealPlannerDB, mealId: Id, kept: boolean): Promise<void> {
  await db.plannedMeals.update(mealId, { locked: kept });
}

/** The best replacements for a meal, for the Swap sheet. Runs in place: one re-score per candidate is quick. */
export async function swapChoices(db: MealPlannerDB, planId: Id, slotKey: string, limit = 4): Promise<SwapOption[]> {
  const r = await loadPlan(db, planId);
  const input = await buildPlannerInput(db, optionsFor(r, r.meals.filter((m) => m.locked)));
  return swapOptions(input, assignmentOf(r.meals), slotKey, limit);
}

/** Puts a chosen meal in a slot. A meal picked by swapping is kept automatically (PLAN-7). The rest stays as it is. */
export async function swapMeal(db: MealPlannerDB, planId: Id, slotKey: string, option: Option): Promise<PlanRecords> {
  const r = await loadPlan(db, planId);
  const input = await buildPlannerInput(db, optionsFor(r, r.meals.filter((m) => m.locked)));
  input.locked = { ...input.locked, [slotKey]: option };
  const result = planFixed(input, { ...assignmentOf(r.meals), [slotKey]: option });
  const records = toRecords(input, result, r.plan.id, { status: r.plan.status, seed: r.plan.seed, ...(r.plan.tightWeek ? { tightWeek: true } : {}) });
  await savePlan(db, records);
  return records;
}

/** "Shuffle the rest": a new plan around the kept meals. */
export async function shuffleRest(db: MealPlannerDB, planId: Id, seed?: number): Promise<PlanRecords> {
  const r = await loadPlan(db, planId);
  return (await generatePlan(db, optionsFor(r, r.meals.filter((m) => m.locked), { seed: seed ?? Math.floor(Math.random() * 2 ** 31) }))).records;
}

/** "Tight week" on or off: re-plans with the same seed and kept meals. */
export async function setTightWeek(db: MealPlannerDB, planId: Id, tight: boolean): Promise<PlanRecords> {
  const r = await loadPlan(db, planId);
  return (await generatePlan(db, optionsFor(r, r.meals.filter((m) => m.locked), { tightWeek: tight }))).records;
}

/** "Looks good": the plan becomes the week's plan, ready for the shopping list. */
export async function acceptPlan(db: MealPlannerDB, planId: Id): Promise<void> {
  await db.mealPlans.update(planId, { status: 'active' });
}
