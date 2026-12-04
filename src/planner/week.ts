// Living through the week (M6): meals made or not, the pantry following along, and replanning from today.
// PLAN-15, PLAN-22, PLAN-23, INV-5.
import type { MealPlannerDB } from '../data/db';
import type { Id, ISODate, MealPlan, PlannedMeal, ShoppingItem } from '../data/schema';
import { addDays } from '../domain/dates';
import type { LunchOverride, Option, PlannerInput, PlanResult } from './engine';
import { planFixed, swapOptions, type SwapOption } from './engine';
import { assignmentOf, buildPlannerInput, loadPlan, runPlanner, toRecords, type PlanRecords } from './plans';

export type Outcome = 'made' | 'half' | 'skipped' | 'ateOut';
export const OUTCOME_LABEL: Record<Outcome, string> = { made: 'Made', half: 'Made half', skipped: 'Didn’t make it', ateOut: 'We ate out' };

const TODDLER_MILK_ML = 473;

/** Has this meal been made (ticked, or assumed because its day passed)? */
export const isMade = (m: PlannedMeal) => m.outcome === 'cooked' || m.outcome === 'unknown';
/** Is this meal settled (made or not), so a replan leaves it alone? */
export const isSettled = (m: PlannedMeal) => m.outcome !== 'planned';

export function outcomeOf(m: PlannedMeal): Outcome | undefined {
  if (m.outcome === 'skipped') return 'skipped';
  if (m.outcome === 'ateOut') return 'ateOut';
  if (isMade(m)) return m.madeFraction === 0.5 ? 'half' : 'made';
  return undefined;
}

// ---------------------------------------------------------------- pantry deductions

/** What making a meal uses: its recipe for everyone eating it now or as leftovers later, its staple side, the veg side. */
async function mealNeeds(db: MealPlannerDB, meal: PlannedMeal, all: PlannedMeal[], fraction: number): Promise<Map<Id, number>> {
  const need = new Map<Id, number>();
  const add = (id: Id, q: number) => need.set(id, (need.get(id) ?? 0) + q * fraction);
  if (meal.kind === 'recipe' && meal.recipeId) {
    const recipe = await db.recipes.get(meal.recipeId);
    if (recipe) {
      // leftovers are cooked with the meal they come from (followed through leftovers of leftovers)
      const takers = new Set<Id>([meal.id]);
      for (let grew = true; grew;) {
        grew = false;
        for (const m of all) if (m.leftoverOfMealId && takers.has(m.leftoverOfMealId) && !takers.has(m.id)) { takers.add(m.id); grew = true; }
      }
      const servings = all.filter((m) => takers.has(m.id)).reduce((t, m) => t + m.servings, 0);
      const lines = await db.recipeIngredients.where('recipeId').equals(recipe.id).toArray();
      for (const l of lines) if (l.ingredientId && !l.optional) add(l.ingredientId, (l.qtyBase * servings) / recipe.servings);
    }
  }
  if (meal.side) add(meal.side.ingredientId, meal.side.qtyBase);
  if (meal.vegSideGrams) {
    const veg = await db.ingredients.where('name').equals('frozen mixed vegetables').first();
    if (veg) add(veg.id, meal.vegSideGrams);
  }
  // the toddler's daily milk goes with breakfast
  if (meal.slot === 'breakfast') {
    const settings = (await db.settings.get('settings'))?.value;
    const toddlers = (settings?.kids ?? []).filter((k) => k.includeInPlans && k.ageYears >= 1 && k.ageYears < 4).length;
    const milk = toddlers ? await db.ingredients.where('name').equals('whole milk').first() : undefined;
    if (milk) need.set(milk.id, (need.get(milk.id) ?? 0) + TODDLER_MILK_ML * toddlers);
  }
  return need;
}

/** Takes from the pantry, soonest use-by first. Status staples (have/low/out) aren't counted. */
async function deduct(db: MealPlannerDB, need: Map<Id, number>): Promise<{ lotId: Id; qtyBase: number }[]> {
  const out: { lotId: Id; qtyBase: number }[] = [];
  for (const [ingredientId, qty] of need) {
    const ing = await db.ingredients.get(ingredientId);
    if (!ing || ing.trackMode === 'status') continue;
    const lots = (await db.inventoryLots.where('ingredientId').equals(ingredientId).toArray())
      .filter((l) => l.qtyBase > 1e-6).sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
    let left = qty;
    for (const l of lots) {
      if (left <= 1e-6) break;
      const take = Math.min(l.qtyBase, left);
      await db.inventoryLots.update(l.id, { qtyBase: l.qtyBase - take });
      out.push({ lotId: l.id, qtyBase: take });
      left -= take;
    }
  }
  return out;
}

async function restore(db: MealPlannerDB, deducted: PlannedMeal['deducted']): Promise<void> {
  for (const d of deducted ?? []) {
    const lot = await db.inventoryLots.get(d.lotId);
    if (lot) await db.inventoryLots.update(lot.id, { qtyBase: lot.qtyBase + d.qtyBase });
  }
}

const TABLES = (db: MealPlannerDB) => [db.plannedMeals, db.inventoryLots, db.recipes, db.recipeIngredients, db.ingredients, db.settings, db.mealPlans];

/**
 * Records what happened to a meal (Mark as made, Made half, Didn't make it, We ate out). The pantry follows: an earlier
 * deduction is put back first, then a made meal takes what it used. `assumed` marks a meal made because its day passed.
 */
export async function setOutcome(db: MealPlannerDB, mealId: Id, outcome: Outcome | 'planned', today: ISODate, assumed = false): Promise<void> {
  await db.transaction('rw', TABLES(db), async () => {
    const meal = await db.plannedMeals.get(mealId);
    if (!meal) return;
    await restore(db, meal.deducted);
    const all = await db.plannedMeals.where('planId').equals(meal.planId).toArray();
    const fraction = outcome === 'half' ? 0.5 : 1;
    const deducted = outcome === 'made' || outcome === 'half' ? await deduct(db, await mealNeeds(db, meal, all, fraction)) : [];
    const patch: Partial<PlannedMeal> = {
      outcome: outcome === 'planned' ? 'planned' : outcome === 'skipped' ? 'skipped' : outcome === 'ateOut' ? 'ateOut' : assumed ? 'unknown' : 'cooked',
      outcomeAt: today, deducted, madeFraction: outcome === 'half' ? 0.5 : undefined
    };
    if (outcome === 'planned') { patch.outcomeAt = undefined; patch.deducted = undefined; }
    await db.plannedMeals.update(mealId, patch);
  });
}

/**
 * Meals whose day has passed count as made (INV-5), so the pantry stays roughly right without any taps.
 * The end-of-week check confirms or corrects them. Returns how many were filled in.
 */
export async function autoComplete(db: MealPlannerDB, today: ISODate): Promise<number> {
  const plans = await db.mealPlans.where('status').equals('active').toArray();
  let n = 0;
  for (const p of plans) {
    const due = (await db.plannedMeals.where('planId').equals(p.id).toArray())
      .filter((m) => m.outcome === 'planned' && m.date < today)
      .sort((a, b) => a.date.localeCompare(b.date));
    for (const m of due) { await setOutcome(db, m.id, 'made', today, true); n++; }
  }
  return n;
}

// ---------------------------------------------------------------- end-of-week check (PLAN-23)

/** A finished week with meals assumed made, waiting for "How did last week go?". */
export async function weekToCheck(db: MealPlannerDB, today: ISODate): Promise<{ plan: MealPlan; meals: PlannedMeal[] } | undefined> {
  const plans = (await db.mealPlans.where('status').equals('active').toArray())
    .filter((p) => addDays(p.startDate, 6) < today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (const p of plans) {
    const meals = (await db.plannedMeals.where('planId').equals(p.id).toArray()).filter((m) => m.outcome === 'unknown' || m.outcome === 'planned');
    return { plan: p, meals: meals.sort((a, b) => a.date.localeCompare(b.date) || a.slotKey.localeCompare(b.slotKey)) };
  }
  return undefined;
}

/** "Looks right": the changes are applied, everything else counts as made, and the week is closed. */
export async function confirmWeek(db: MealPlannerDB, planId: Id, changes: Record<Id, Outcome>, today: ISODate): Promise<void> {
  const meals = await db.plannedMeals.where('planId').equals(planId).toArray();
  for (const m of meals.sort((a, b) => a.date.localeCompare(b.date))) {
    const c = changes[m.id];
    if (c) await setOutcome(db, m.id, c, today);
    else if (m.outcome === 'unknown' || m.outcome === 'planned') await setOutcome(db, m.id, outcomeOf(m) ?? 'made', today);
  }
  await db.mealPlans.update(planId, { status: 'done' });
}

// ---------------------------------------------------------------- replanning (PLAN-15, PLAN-22)

/**
 * The plan from `fromDate` on, as planner input: meals already settled stay out, kept meals stay put, and leftovers of
 * meals already made come from the fridge. `unlock` frees meals to be planned again even if kept (a changed day).
 */
export async function remainingInput(
  db: MealPlannerDB, r: PlanRecords, fromDate: ISODate, unlock: (m: PlannedMeal) => boolean = () => false, timeBudgetMs?: number, seed?: number
) {
  const from = fromDate < r.plan.startDate ? r.plan.startDate : fromDate;
  const byId = new Map(r.meals.map((m) => [m.id, m]));
  const done = r.meals.filter((m) => m.date < from || isSettled(m));
  const open = r.meals.filter((m) => m.date >= from && !isSettled(m));
  const all = assignmentOf(r.meals);
  const optionFor = (m: PlannedMeal): Option | undefined => {
    if (m.kind === 'leftover' && m.leftoverOfMealId) {
      const src = byId.get(m.leftoverOfMealId);
      if (src && (isSettled(src) || src.date < from)) {
        // the source was made before the replan: its food is in the fridge (or it wasn't made, so this lunch is free)
        if (src && isMade(src) && src.recipeId) return { type: 'cooked', recipeId: src.recipeId, madeOn: src.date, mealId: src.id };
        return undefined;
      }
    }
    return all[m.slotKey];
  };
  const locked: Record<string, Option> = {};
  const kept = new Set<string>();
  for (const m of open) {
    if (unlock(m)) continue;
    const o = optionFor(m);
    if (!o) continue;
    if (m.locked || o.type === 'cooked') locked[m.slotKey] = o;
    if (m.locked) kept.add(m.slotKey);
  }
  const input = await buildPlannerInput(db, {
    startDate: r.plan.startDate, seed: seed ?? r.plan.seed + 1, lunchOverrides: r.plan.overrides, tightWeek: r.plan.tightWeek, timeBudgetMs
  });
  input.fromDate = from;
  input.skipSlots = done.filter((m) => m.date >= from).map((m) => m.slotKey);
  input.locked = locked;
  // the current choice for every open slot, for re-pricing without a search (refresh)
  const current: Record<string, Option> = {};
  for (const m of open) { const o = optionFor(m); if (o) current[m.slotKey] = o; }
  return { input, current, kept, open, done };
}

/** Saves a partly re-planned week: settled meals stay as they are; open meals and the open shopping list are replaced. */
async function saveRemaining(db: MealPlannerDB, r: PlanRecords, input: PlannerInput, result: PlanResult, kept: Set<string>, open: PlannedMeal[], today: ISODate, replanned = true) {
  const fresh = toRecords(input, result, r.plan.id, {}, kept);
  const t = fresh.plan.totals!;
  await db.transaction('rw', [db.mealPlans, db.plannedMeals, db.shoppingItems], async () => {
    await db.plannedMeals.bulkDelete(open.map((m) => m.id));
    await db.plannedMeals.bulkAdd(fresh.meals);
    const openItems = (await db.shoppingItems.where('planId').equals(r.plan.id).toArray()).filter((i) => i.state === 'open' && !i.isExtra);
    await db.shoppingItems.bulkDelete(openItems.map((i) => i.id));
    // what's already bought stays on the list; only what's still missing is added
    await db.shoppingItems.bulkAdd(fresh.shopping);
    await db.mealPlans.update(r.plan.id, {
      // the week's groceries: what's already been bought plus what's still to buy
      totals: { ...t, cashCents: t.cashCents + boughtCents(r.shopping) },
      blockingRules: fresh.plan.blockingRules, warnings: fresh.plan.warnings, overrides: input.lunchOverrides ?? {},
      ...(replanned ? { replannedAt: today } : {})
    });
  });
  return fresh;
}

const boughtCents = (items: ShoppingItem[]) => items.filter((i) => i.state === 'bought' && !i.isExtra).reduce((t, i) => t + (i.actualCents ?? i.estCents), 0);

/** "Replan from today" (PLAN-15): keeps what's been eaten and cooked, and plans the rest around the pantry as it is now. */
export async function replanFromToday(db: MealPlannerDB, planId: Id, today: ISODate, timeBudgetMs?: number, seed?: number): Promise<PlanResult> {
  const r = await loadPlan(db, planId);
  const { input, kept, open } = await remainingInput(db, r, today, () => false, timeBudgetMs, seed);
  const result = await runPlanner(input);
  await saveRemaining(db, r, input, result, kept, open, today);
  return result;
}

/**
 * One-off lunch change for a day (PLAN-22), e.g. daycare closed: that day's lunches (and leftovers made from them) are
 * planned again; nothing else changes.
 */
export async function changeLunches(db: MealPlannerDB, planId: Id, date: ISODate, lunches: LunchOverride | null, today: ISODate, timeBudgetMs = 600): Promise<PlanResult> {
  const r0 = await loadPlan(db, planId);
  const overrides = { ...r0.plan.overrides };
  if (lunches) overrides[date] = lunches; else delete overrides[date];
  await db.mealPlans.update(planId, { overrides });
  const r = await loadPlan(db, planId);
  const changing = new Set(r.meals.filter((m) => m.date === date && m.slot === 'lunch').map((m) => m.id));
  for (let grew = true; grew;) {           // leftovers of those lunches follow them
    grew = false;
    for (const m of r.meals) if (m.leftoverOfMealId && changing.has(m.leftoverOfMealId) && !changing.has(m.id)) { changing.add(m.id); grew = true; }
  }
  // everything else open stays exactly as it is, kept or not
  const { input, current, kept, open } = await remainingInput(db, r, today, (m) => changing.has(m.id), timeBudgetMs);
  for (const m of open) if (!changing.has(m.id) && current[m.slotKey]) input.locked![m.slotKey] = current[m.slotKey]!;
  const result = await runPlanner(input);
  await saveRemaining(db, r, input, result, kept, open, today);
  return result;
}

/** Re-prices the open shopping list against the pantry as it is now, with the same meals (SHOP-7 "Refresh"). */
export async function refreshList(db: MealPlannerDB, planId: Id, today: ISODate): Promise<void> {
  const r = await loadPlan(db, planId);
  const { input, current, kept } = await remainingInput(db, r, today);
  const result = planFixed(input, current);
  // meals stay as they are: only the shopping list changes
  const fresh = toRecords(input, result, r.plan.id, {}, kept);
  await db.transaction('rw', [db.shoppingItems], async () => {
    const openItems = (await db.shoppingItems.where('planId').equals(r.plan.id).toArray()).filter((i) => i.state === 'open' && !i.isExtra);
    await db.shoppingItems.bulkDelete(openItems.map((i) => i.id));
    await db.shoppingItems.bulkAdd(fresh.shopping);
  });
}

/** Swap choices for a meal in a week that's under way: priced against the rest of the week from today. */
export async function swapChoicesFrom(db: MealPlannerDB, planId: Id, slotKey: string, today: ISODate, limit = 4): Promise<SwapOption[]> {
  const r = await loadPlan(db, planId);
  const { input, current } = await remainingInput(db, r, today);
  return swapOptions(input, current, slotKey, limit);
}

/** Swap in a week that's under way: meals already made or settled stay exactly as they are. */
export async function swapMealFrom(db: MealPlannerDB, planId: Id, slotKey: string, option: Option, today: ISODate): Promise<void> {
  const r = await loadPlan(db, planId);
  const { input, current, kept, open } = await remainingInput(db, r, today);
  input.locked = { ...input.locked, [slotKey]: option };
  kept.add(slotKey);
  const result = planFixed(input, { ...current, [slotKey]: option });
  await saveRemaining(db, r, input, result, kept, open, today, false);
}

/** "Tight week" in a week that's under way: the rest of the week is re-planned for the least cash. */
export async function setTightWeekFrom(db: MealPlannerDB, planId: Id, tight: boolean, today: ISODate): Promise<void> {
  await db.mealPlans.update(planId, { tightWeek: tight || undefined });
  await replanFromToday(db, planId, today);
}

/** Has the week started for this plan: anything settled, or its first day passed? Then changes keep what's done. */
export const underWay = (r: PlanRecords, today: ISODate) => r.meals.some(isSettled) || today > r.plan.startDate;

