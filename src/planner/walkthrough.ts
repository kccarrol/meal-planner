// "Plan a week" walkthrough (PLAN-25): the week's answers and picked dishes become a saved draft plan.
import type { MealPlannerDB } from '../data/db';
import type { Id, ISODate, MealPlan, Weekday, WeekPrefs } from '../data/schema';
import { addDays, daysBetween } from '../domain/dates';
import { underWay } from './edits';
import { isSettled } from './week';
import { newId } from '../data/ids';
import type { LunchOverride } from './engine';
import { placePicks, type Pick } from './picks';
import { COUNTED_MEALS, mealCount, planDays, planLastDay, WEEK_DAYS, weekPeople, withMealCounts } from './weekPrefs';
import { buildPlannerInput, loadPlan, nextPlanStart, runPlanner, savePlan, toRecords, type PlanRecords } from './plans';

export interface WeekAnswers {
  startDate: ISODate;
  week: WeekPrefs;
  picks: Pick[];
  /** Weekdays daycare is closed: the kids eat lunch at home with everyone. */
  daycareClosed: ISODate[];
  tightWeek: boolean;
}

/** Daycare closed: that day's lunches are one lunch at home for everyone (as on the Plan screen's day card). */
export const CLOSED_LUNCH: LunchOverride = [{ group: 'all', mode: 'home' }];

/**
 * What the walkthrough can make: a new plan after every plan there is, or a redo of one already made. A redo of a plan
 * not yet under way replaces it from its first day. A redo of a plan under way keeps what's been made: the old plan
 * ends the day before, and the new one starts today (tomorrow if something was already made today).
 */
export type PlanTarget =
  | { kind: 'next'; startDate: ISODate }
  | { kind: 'redo'; planId: Id; startDate: ISODate; oldStart: ISODate; end: ISODate; status: MealPlan['status']; underWay: boolean };

export function planTargets(
  today: ISODate, shoppingDay: Weekday, around: { now?: PlanRecords; upcoming?: PlanRecords; latest?: MealPlan }
): PlanTarget[] {
  const existing = [around.now, around.upcoming].filter((r): r is PlanRecords => !!r);
  const ends = [around.latest, ...existing.map((r) => r.plan)].filter((p): p is MealPlan => !!p);
  const last = ends.reduce<MealPlan | undefined>((m, p) => (!m || planLastDay(p) > planLastDay(m) ? p : m), undefined);
  const out: PlanTarget[] = [{ kind: 'next', startDate: nextPlanStart(today, shoppingDay, last) }];
  for (const r of existing) {
    const going = underWay(r, today);
    const from = !going ? r.plan.startDate
      : r.meals.some((m) => m.date === today && isSettled(m)) ? addDays(today, 1) : today;
    if (from > planLastDay(r.plan)) continue;     // nothing left of it to redo
    out.push({ kind: 'redo', planId: r.plan.id, startDate: from, oldStart: r.plan.startDate, end: planLastDay(r.plan), status: r.plan.status, underWay: going });
  }
  return out;
}

/**
 * Ends a plan the day before `from`, for a redo of a plan under way: meals still to come and the open shopping list
 * go; meals already made or settled, and what's been bought, stay (and come up in the end-of-week check).
 */
export async function endPlanBefore(db: MealPlannerDB, planId: Id, from: ISODate): Promise<void> {
  const r = await loadPlan(db, planId);
  const days = daysBetween(r.plan.startDate, from);
  if (days < 1) throw new Error('A plan can only be ended after its first day.');
  await db.transaction('rw', [db.mealPlans, db.plannedMeals, db.shoppingItems], async () => {
    await db.plannedMeals.bulkDelete(r.meals.filter((m) => m.date >= from && !isSettled(m)).map((m) => m.id));
    await db.shoppingItems.bulkDelete(r.shopping.filter((i) => i.state === 'open' && !i.isExtra).map((i) => i.id));
    await db.mealPlans.update(planId, { week: { ...(r.plan.week ?? {}), days } });
  });
}

/**
 * Makes and saves the plan. `endBefore`: the plan under way this one takes over from (it ends the day before this
 * plan starts), once the new plan is made.
 */
export async function planFromAnswers(
  db: MealPlannerDB, a: WeekAnswers, o: { seed?: number; timeBudgetMs?: number; endBefore?: Id } = {}
): Promise<{ records: PlanRecords; notes: string[] }> {
  const input = await buildPlannerInput(db, {
    startDate: a.startDate, seed: o.seed, tightWeek: a.tightWeek, week: a.week, timeBudgetMs: o.timeBudgetMs,
    lunchOverrides: Object.fromEntries(a.daycareClosed.map((d) => [d, CLOSED_LUNCH]))
  });
  if (!weekPeople(input.settings, input.week).length) throw new Error('Nobody is eating this week. Add someone on the first step.');
  const placement = placePicks(input, a.picks);
  input.locked = { ...input.locked, ...placement.locked };
  const result = await runPlanner(input);
  const records = toRecords(input, result, newId(), a.tightWeek ? { tightWeek: true } : {});
  if (o.endBefore) await endPlanBefore(db, o.endBefore, a.startDate);
  await savePlan(db, records);
  return { records, notes: placement.notes };
}

/** The answers a saved draft was made from, so "Start over" opens the walkthrough where the household left it. */
export function answersFromPlan(r: PlanRecords): WeekAnswers {
  const closed = (l: LunchOverride) => l.length === 1 && l[0]!.group === 'all' && l[0]!.mode === 'home';
  return {
    startDate: r.plan.startDate,
    week: withMealCounts(r.plan.week ?? {}),
    picks: r.meals
      .filter((m) => m.locked && m.kind === 'recipe' && m.recipeId && m.slot !== 'snack' && !m.smoothie)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => ({ recipeId: m.recipeId!, mealType: m.slot as Pick['mealType'] })),
    daycareClosed: Object.entries(r.plan.overrides).filter(([, l]) => closed(l)).map(([d]) => d).sort(),
    tightWeek: !!r.plan.tightWeek
  };
}

/** Week answers without empty parts, so a usual week stores nothing. A meal planned every day needs no count. */
export function tidyWeek(w: WeekPrefs): WeekPrefs {
  const counts = Object.fromEntries(COUNTED_MEALS.filter((m) => mealCount(w, m) < planDays(w) && w.mealCounts?.[m] !== undefined)
    .map((m) => [m, mealCount(w, m)]));
  return {
    ...(w.away?.length ? { away: w.away } : {}),
    ...(w.guests ? { guests: w.guests } : {}),
    ...(Object.keys(counts).length ? { mealCounts: counts } : {}),
    ...(w.mealsOff?.length ? { mealsOff: w.mealsOff } : {}),
    ...(w.noDinner?.length ? { noDinner: [...w.noDinner].sort() } : {}),
    ...(planDays(w) !== WEEK_DAYS ? { days: planDays(w) } : {})
  };
}
