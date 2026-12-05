// "Plan a week" walkthrough (PLAN-25): the week's answers and picked dishes become a saved draft plan.
import type { MealPlannerDB } from '../data/db';
import type { Id, ISODate, MealPlan, Weekday, WeekPrefs } from '../data/schema';
import { addDays, daysBetween } from '../domain/dates';
import { underWay } from './edits';
import { isSettled } from './week';
import { newId } from '../data/ids';
import type { LunchOverride } from './engine';
import { placePicks, type Pick } from './picks';
import { planDays, planLastDay, WEEK_DAYS, weekPeople } from './weekPrefs';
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
 * What the walkthrough makes. There is one plan at a time: with none, a new one from the next shopping day; with one,
 * it is replaced. A plan not yet under way is replaced from its first day. A plan under way keeps what's been made:
 * it ends the day before, and the new one starts today (tomorrow if something was already made today).
 */
export type PlanTarget =
  | { kind: 'new'; startDate: ISODate }
  | { kind: 'replace'; planId: Id; startDate: ISODate; oldStart: ISODate; end: ISODate; status: MealPlan['status']; underWay: boolean };

export function planTarget(
  today: ISODate, shoppingDay: Weekday, around: { now?: PlanRecords; upcoming?: PlanRecords; latest?: MealPlan }
): PlanTarget {
  for (const r of [around.now, around.upcoming]) {
    if (!r) continue;
    const going = underWay(r, today);
    const from = !going ? r.plan.startDate
      : r.meals.some((m) => m.date === today && isSettled(m)) ? addDays(today, 1) : today;
    if (from > planLastDay(r.plan)) continue;     // nothing left of it to replace
    return { kind: 'replace', planId: r.plan.id, startDate: from, oldStart: r.plan.startDate, end: planLastDay(r.plan), status: r.plan.status, underWay: going };
  }
  const ends = [around.latest, around.now?.plan].filter((p): p is MealPlan => !!p);
  const last = ends.reduce<MealPlan | undefined>((m, p) => (!m || planLastDay(p) > planLastDay(m) ? p : m), undefined);
  return { kind: 'new', startDate: nextPlanStart(today, shoppingDay, last) };
}

/**
 * One plan at a time: drops every plan but `keep` that hasn't started yet, and every other draft. Plans that have
 * started (the one a new plan took over from included) stay: what was made and bought there is history.
 */
export async function dropOtherPlans(db: MealPlannerDB, keep: Id, today: ISODate): Promise<void> {
  await db.transaction('rw', [db.mealPlans, db.plannedMeals, db.shoppingItems], async () => {
    const gone = (await db.mealPlans.toArray())
      .filter((p) => p.id !== keep && (p.startDate > today || (p.status === 'draft' && planLastDay(p) >= today)))
      .map((p) => p.id);
    if (!gone.length) return;
    await db.plannedMeals.where('planId').anyOf(gone).delete();
    await db.shoppingItems.where('planId').anyOf(gone).delete();
    await db.mealPlans.bulkDelete(gone);
  });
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
 * Makes and saves the plan, the only plan there is from then on. `endBefore`: the plan under way this one takes over from (it ends the day before this
 * plan starts), once the new plan is made.
 */
export async function planFromAnswers(
  db: MealPlannerDB, a: WeekAnswers, o: { today: ISODate; seed?: number; timeBudgetMs?: number; endBefore?: Id }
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
  await dropOtherPlans(db, records.plan.id, o.today);
  return { records, notes: placement.notes };
}

/** The answers a saved draft was made from, so "Start over" opens the walkthrough where the household left it. */
export function answersFromPlan(r: PlanRecords): WeekAnswers {
  const closed = (l: LunchOverride) => l.length === 1 && l[0]!.group === 'all' && l[0]!.mode === 'home';
  return {
    startDate: r.plan.startDate,
    week: r.plan.week ?? {},
    picks: r.meals
      .filter((m) => m.locked && m.kind === 'recipe' && m.recipeId && m.slot !== 'snack' && !m.smoothie)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => ({ recipeId: m.recipeId!, mealType: m.slot as Pick['mealType'] })),
    daycareClosed: Object.entries(r.plan.overrides).filter(([, l]) => closed(l)).map(([d]) => d).sort(),
    tightWeek: !!r.plan.tightWeek
  };
}

/** Week answers without empty parts, so a usual week stores nothing. */
export function tidyWeek(w: WeekPrefs): WeekPrefs {
  return {
    ...(w.away?.length ? { away: w.away } : {}),
    ...(w.guests ? { guests: w.guests } : {}),
    ...(w.mealsOff?.length ? { mealsOff: w.mealsOff } : {}),
    ...(w.noDinner?.length ? { noDinner: [...w.noDinner].sort() } : {}),
    ...(planDays(w) !== WEEK_DAYS ? { days: planDays(w) } : {})
  };
}
