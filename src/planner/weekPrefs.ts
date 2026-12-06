// This week's answers from the "Plan a week" walkthrough (PLAN-25): who's eating and which meals are planned.
import type { ISODate, RecipeMeal, Settings, WeekPrefs } from '../data/schema';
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

/** The meals a plan can hold, in the order they're listed. */
export const PLAN_MEALS: RecipeMeal[] = ['breakfast', 'lunch', 'dinner', 'snack', 'smoothie'];

/** How many of a meal the plan holds: the walkthrough's count, else one a day (smoothies only with the daily-smoothie setting). */
export function mealCount(w: WeekPrefs | undefined, meal: RecipeMeal, dailySmoothie: boolean): number {
  const days = planDays(w);
  const n = w?.counts?.[meal];
  if (n !== undefined) return Math.min(days, Math.max(0, Math.round(n)));
  if (meal === 'smoothie') return dailySmoothie ? days : 0;
  return w?.mealsOff?.includes(meal) ? 0 : days;
}

/** Spreads `count` meals over `days` days as evenly as it can, leaning early (fresh food first): is day `day` one of them? */
export const spreadDay = (count: number, days: number, day: number) => Math.ceil(((day + 1) * count) / days) > Math.ceil((day * count) / days);

/** Is this meal planned on this day of the plan (day 0 = its first)? */
export function mealOn(w: WeekPrefs | undefined, meal: RecipeMeal, day: number, date: ISODate, dailySmoothie: boolean): boolean {
  if (meal === 'dinner' && w?.noDinner?.includes(date)) return false;
  return spreadDay(mealCount(w, meal, dailySmoothie), planDays(w), day);
}

/**
 * Is part of this day's food left to the household (fewer meals than days, a night out)? Then the day's calorie and
 * produce checks are skipped: the planner can't see what's eaten elsewhere.
 */
export function partOfDayOff(w: WeekPrefs | undefined, day: number, date: ISODate): boolean {
  if (!w) return false;
  return (['breakfast', 'lunch', 'dinner', 'snack'] as const).some((m) => !mealOn(w, m, day, date, false));
}

/** True when the answers change nothing, so the plan needn't store them. */
export function isUsualWeek(w?: WeekPrefs): boolean {
  return !w || (!w.away?.length && !w.guests && !w.mealsOff?.length && !w.noDinner?.length && !Object.keys(w.counts ?? {}).length && planDays(w) === WEEK_DAYS);
}
