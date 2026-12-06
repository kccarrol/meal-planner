// Changing a week's plan from the Plan screen (PLAN-7, PLAN-15): keep, swap, shuffle, tight week and approve.
// Each change works out for itself whether the week has started. Before it starts, the draft is re-planned as a whole;
// once it's under way, meals already made or settled stay exactly as they are and only the rest of the week changes.
import type { MealPlannerDB } from '../data/db';
import type { Id, ISODate, PlannedMeal } from '../data/schema';
import { planFixed, swapOptions, type Option, type SwapOption } from './engine';
import { assignmentOf, buildPlannerInput, generatePlan, loadPlan, savePlan, toRecords, type PlanOptions, type PlanRecords } from './plans';
import { isSettled, remainingInput, replanFromToday, saveRemaining } from './week';

/** Has the week started for this plan: anything settled, or its first day passed? Then changes keep what's done. */
export const underWay = (r: PlanRecords, today: ISODate) => r.meals.some(isSettled) || today > r.plan.startDate;

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

/** "Keep this" on or off (PLAN-7). */
export async function setKept(db: MealPlannerDB, mealId: Id, kept: boolean): Promise<void> {
  await db.plannedMeals.update(mealId, { locked: kept });
}

/** "Looks good": the plan becomes the week's plan, ready for the shopping list. */
export async function acceptPlan(db: MealPlannerDB, planId: Id): Promise<void> {
  await db.mealPlans.update(planId, { status: 'active' });
}

/** The best replacements for a meal, for the Swap sheet, each priced against the rest of the week. */
export async function swapChoices(db: MealPlannerDB, planId: Id, slotKey: string, today: ISODate, limit = 4): Promise<SwapOption[]> {
  const r = await loadPlan(db, planId);
  if (underWay(r, today)) {
    const { input, current } = await remainingInput(db, r, today);
    return swapOptions(input, current, slotKey, limit);
  }
  const input = await buildPlannerInput(db, draftOptions(r));
  return swapOptions(input, assignmentOf(r.meals), slotKey, limit);
}

/** Puts a chosen meal in a slot. A meal picked by swapping is kept automatically (PLAN-7); nothing else changes. */
export async function swapMeal(db: MealPlannerDB, planId: Id, slotKey: string, option: Option, today: ISODate): Promise<PlanRecords> {
  const r = await loadPlan(db, planId);
  if (underWay(r, today)) {
    const { input, current, kept, open } = await remainingInput(db, r, today);
    input.locked = { ...input.locked, [slotKey]: option };
    kept.add(slotKey);
    await saveRemaining(db, r, input, planFixed(input, { ...current, [slotKey]: option }), kept, open, today, false);
    return loadPlan(db, planId);
  }
  const input = await buildPlannerInput(db, draftOptions(r));
  input.locked = { ...input.locked, [slotKey]: option };
  const result = planFixed(input, { ...assignmentOf(r.meals), [slotKey]: option });
  const records = toRecords(input, result, r.plan.id, { status: r.plan.status, seed: r.plan.seed, ...(r.plan.tightWeek ? { tightWeek: true } : {}) });
  await savePlan(db, records);
  return records;
}

/** "Shuffle the rest": a new plan around the kept meals (and, in a week under way, around what's been made). */
export async function shuffleRest(db: MealPlannerDB, planId: Id, today: ISODate, seed = randomSeed()): Promise<PlanRecords> {
  const r = await loadPlan(db, planId);
  if (underWay(r, today)) {
    await replanFromToday(db, planId, today, undefined, seed);
    return loadPlan(db, planId);
  }
  return (await generatePlan(db, draftOptions(r, { seed }), { status: r.plan.status })).records;
}

/** "Tight week" on or off: re-plans for the least cash at the till, keeping kept meals and the same seed. */
export async function setTightWeek(db: MealPlannerDB, planId: Id, tight: boolean, today: ISODate): Promise<PlanRecords> {
  const r = await loadPlan(db, planId);
  if (underWay(r, today)) {
    await db.mealPlans.update(planId, { tightWeek: tight || undefined });
    await replanFromToday(db, planId, today);
    return loadPlan(db, planId);
  }
  return (await generatePlan(db, draftOptions(r, { tightWeek: tight }), { status: r.plan.status })).records;
}

/** Planner options for re-planning a draft: same week, seed, lunch changes and tight-week setting, kept meals locked. */
function draftOptions(r: PlanRecords, over: Partial<PlanOptions> = {}): PlanOptions {
  const locked: PlannedMeal[] = r.meals.filter((m) => m.locked);
  return { startDate: r.plan.startDate, seed: r.plan.seed, lunchOverrides: r.plan.overrides, tightWeek: r.plan.tightWeek, week: r.plan.week, locked, ...over };
}
