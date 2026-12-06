// This week's answers from the "Plan a week" walkthrough (PLAN-25): who's eating and which meals are planned.
import type { ISODate, MealType, Settings, WeekPrefs } from '../data/schema';
import { addDays } from '../domain/dates';
import { plannedPeople, type Person } from '../domain/portions';

export const WEEK_DAYS = 7;
export const MIN_PLAN_DAYS = 2;
/** Longest plan: two weeks, for a household that shops less often than weekly. */
export const MAX_PLAN_DAYS = 14;

/** How many days the plan covers, from its first day: a week unless the walkthrough said otherwise (2–14). */
export function planDays(w?: WeekPrefs): number {
  const n = Math.round(w?.days ?? WEEK_DAYS);
  // a plan ended early by a redo can be a single day; the walkthrough offers 2 at least
  return Number.isFinite(n) ? Math.min(MAX_PLAN_DAYS, Math.max(1, n)) : WEEK_DAYS;
}

/** The last day a plan covers. */
export const planLastDay = (p: { startDate: ISODate; week?: WeekPrefs }) => addDays(p.startDate, planDays(p.week) - 1);

/** A guest is planned as an adult with a middle-of-the-range calorie reference. */
export const GUEST_KCAL = 2200;
export const MAX_GUESTS = 8;

export const guestId = (i: number) => `guest${i + 1}`;

/** The people planned for this week: the household's usual eaters minus anyone away, plus guests. */
export function weekPeople(s: Pick<Settings, 'adults' | 'kids'>, w?: WeekPrefs): Person[] {
  const away = new Set(w?.away ?? []);
  const guests = Array.from({ length: Math.min(MAX_GUESTS, Math.max(0, w?.guests ?? 0)) }, (_, i): Person => ({
    id: guestId(i), kind: 'adult', kcalRef: GUEST_KCAL
  }));
  return [...plannedPeople(s).filter((p) => !away.has(p.id)), ...guests];
}

/** Names for everyone who can appear in a plan, guests included. */
export function guestNames(w?: WeekPrefs): [string, string][] {
  return Array.from({ length: Math.min(MAX_GUESTS, w?.guests ?? 0) }, (_, i) => [guestId(i), `Guest ${i + 1}`]);
}

/** Nights out this week: a count (meals aren't tied to days). Plans saved before counts kept their dates. */
export function nightsOut(w?: WeekPrefs): number {
  const n = Math.round(w?.nightsOut ?? 0) + (w?.noDinner?.length ?? 0);
  return Math.min(planDays(w), Math.max(0, n));
}

/**
 * The plan's dates without a planned dinner. Nights out are a count; behind the scenes the planner leaves the dinners
 * off the last nights of the plan, so food bought on shopping day is eaten while it's fresh.
 */
export function noDinnerDates(start: ISODate, w?: WeekPrefs): Set<ISODate> {
  const out = new Set<ISODate>(w?.noDinner ?? []);
  for (let d = planDays(w) - 1; d >= 0 && out.size < nightsOut(w); d--) out.add(addDays(start, d));
  return out;
}

/** Is this meal left out of the plan this week? `noDinner` comes from `noDinnerDates`. */
export function mealOff(w: WeekPrefs | undefined, mealType: MealType, date: ISODate, noDinner: Set<ISODate> = new Set()): boolean {
  if (w?.mealsOff?.includes(mealType)) return true;
  return mealType === 'dinner' && noDinner.has(date);
}

/** Is part of this day's food left to the household (a meal off, a night out)? Then snacks aren't sized to close the day. */
export function partOfDayOff(w: WeekPrefs | undefined, date: ISODate, noDinner: Set<ISODate> = new Set()): boolean {
  return !!w?.mealsOff?.length || noDinner.has(date);
}

/** True when the answers change nothing, so the plan needn't store them. */
export function isUsualWeek(w?: WeekPrefs): boolean {
  return !w || (!w.away?.length && !w.guests && !w.mealsOff?.length && !nightsOut(w) && !w.daycareOff && planDays(w) === WEEK_DAYS);
}
