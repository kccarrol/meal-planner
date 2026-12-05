// Changing a week's plan from the Plan screen (PLAN-7, PLAN-15): keep, swap, shuffle, tight week and approve.
// Each change works out for itself whether the week has started. Before it starts, the draft is re-planned as a whole;
// once it's under way, meals already made or settled stay exactly as they are and only the rest of the week changes.
import type { MealPlannerDB } from '../data/db';
import type { Id, ISODate, PlannedMeal } from '../data/schema';
import { planFixed, swapOptions, type Option, type PlannerInput, type PlanResult, type SwapOption } from './engine';
import { lineSwapOptions, type LineSwapChoices } from './explain';
import { assignmentOf, buildPlannerInput, chosenSwapsOf, generatePlan, loadPlan, savePlan, toRecords, type PlanOptions, type PlanRecords } from './plans';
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

/**
 * The plan as it can be changed now, with a way to save a re-scored version of it: a draft as a whole, or (once the
 * week is under way) only what's still open.
 */
async function editable(db: MealPlannerDB, r: PlanRecords, today: ISODate): Promise<{
  input: PlannerInput; assignment: Record<string, Option>; keep: (slotKey: string) => void; save: (result: PlanResult) => Promise<unknown>;
}> {
  if (underWay(r, today)) {
    const { input, current, kept, open } = await remainingInput(db, r, today);
    return {
      input, assignment: current,
      keep: (k) => { if (current[k]) { input.locked = { ...input.locked, [k]: current[k]! }; kept.add(k); } },
      save: (result) => saveRemaining(db, r, input, result, kept, open, today, false)
    };
  }
  const input = await buildPlannerInput(db, draftOptions(r));
  const assignment = assignmentOf(r.meals);
  return {
    input, assignment,
    keep: (k) => { if (assignment[k]) input.locked = { ...input.locked, [k]: assignment[k]! }; },
    save: (result) => savePlan(db, toRecords(input, result, r.plan.id, { status: r.plan.status, seed: r.plan.seed, ...(r.plan.tightWeek ? { tightWeek: true } : {}) }))
  };
}

/** The vegetables or fruit a meal could use for its "or any …" lines, each priced against the week (meal sheet). */
export async function lineSwapChoices(db: MealPlannerDB, planId: Id, mealId: Id, today: ISODate): Promise<LineSwapChoices[]> {
  const r = await loadPlan(db, planId);
  const meal = r.meals.find((m) => m.id === mealId);
  if (!meal || meal.kind !== 'recipe' || !meal.swaps?.length || isSettled(meal)) return [];
  const { input, assignment } = await editable(db, r, today);
  return lineSwapOptions(input, assignment, meal.slotKey);
}

/**
 * Uses this vegetable or fruit for one of a meal's "or any …" lines (or, with null, lets the planner pick again). The
 * meal is kept, like a swapped meal (PLAN-7), so the choice survives a shuffle; the shopping list follows.
 */
export async function chooseLineSwap(db: MealPlannerDB, planId: Id, mealId: Id, lineId: Id, ingredientId: Id | null, today: ISODate): Promise<void> {
  const r = await loadPlan(db, planId);
  const meal = r.meals.find((m) => m.id === mealId);
  if (!meal || meal.kind !== 'recipe' || isSettled(meal)) return;
  const { input, assignment, keep, save } = await editable(db, r, today);
  const mine = { ...input.chosenSwaps?.[meal.slotKey] };
  if (ingredientId) mine[lineId] = ingredientId; else delete mine[lineId];
  input.chosenSwaps = { ...input.chosenSwaps, [meal.slotKey]: mine };
  if (ingredientId) keep(meal.slotKey);
  await save(planFixed(input, assignment));
}

/** "Shuffle the rest": a new plan around the kept meals (and, in a week under way, around what's been made). */
export async function shuffleRest(db: MealPlannerDB, planId: Id, today: ISODate, seed = randomSeed()): Promise<PlanRecords> {
  const r = await loadPlan(db, planId);
  if (underWay(r, today)) {
    await replanFromToday(db, planId, today, undefined, seed);
    return loadPlan(db, planId);
  }
  return (await generatePlan(db, draftOptions(r, { seed }))).records;
}

/** "Tight week" on or off: re-plans for the least cash at the till, keeping kept meals and the same seed. */
export async function setTightWeek(db: MealPlannerDB, planId: Id, tight: boolean, today: ISODate): Promise<PlanRecords> {
  const r = await loadPlan(db, planId);
  if (underWay(r, today)) {
    await db.mealPlans.update(planId, { tightWeek: tight || undefined });
    await replanFromToday(db, planId, today);
    return loadPlan(db, planId);
  }
  return (await generatePlan(db, draftOptions(r, { tightWeek: tight }))).records;
}

/** Planner options for re-planning a draft: same week, seed, lunch changes and tight-week setting, kept meals locked. */
function draftOptions(r: PlanRecords, over: Partial<PlanOptions> = {}): PlanOptions {
  const locked: PlannedMeal[] = r.meals.filter((m) => m.locked);
  return {
    startDate: r.plan.startDate, seed: r.plan.seed, lunchOverrides: r.plan.overrides, tightWeek: r.plan.tightWeek, week: r.plan.week, locked,
    chosenSwaps: chosenSwapsOf(r.meals), ...over
  };
}
