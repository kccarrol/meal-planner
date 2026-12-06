// This week's answers from the "Plan a week" walkthrough (PLAN-25): who's eating and which meals are planned.
import type { CountedMeal, ISODate, MealCounts, Settings, WeekPrefs } from '../data/schema';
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

export const COUNTED_MEALS: CountedMeal[] = ['breakfast', 'lunch', 'dinner', 'snack', 'smoothie'];

/** How many of this meal the plan has: every day unless the answers say fewer (older plans: a meal off is 0). */
export function mealCount(w: WeekPrefs | undefined, meal: CountedMeal): number {
  const days = planDays(w);
  if (meal !== 'smoothie' && w?.mealsOff?.includes(meal)) return 0;
  const n = w?.mealCounts?.[meal];
  if (n === undefined || !Number.isFinite(n)) return days;
  return Math.min(days, Math.max(0, Math.round(n)));
}

/** `n` of `days` days, spread as evenly as they go (3 of 7 → days 1, 3, 5). */
export function spreadDays(days: number[], n: number): number[] {
  if (n >= days.length) return [...days];
  return Array.from({ length: n }, (_, i) => days[Math.floor(((i + 0.5) * days.length) / n)]!);
}

/**
 * The days (0 = the plan's first day) that have this meal, when the plan has fewer of it than days; undefined = every
 * day. The planner picks them the same way every time, so swaps and re-plans keep the same days: dinners, breakfasts,
 * snacks and smoothies spread evenly across the plan; lunches first on days after a dinner, for its leftovers.
 */
export function mealDays(w: WeekPrefs | undefined, meal: CountedMeal): Set<number> | undefined {
  const days = planDays(w);
  const n = mealCount(w, meal);
  if (n >= days) return undefined;
  const all = Array.from({ length: days }, (_, d) => d);
  if (meal !== 'lunch') return new Set(spreadDays(all, n));
  const dinners = mealDays(w, 'dinner');
  if (!dinners) return new Set(spreadDays(all, n));
  const after = all.filter((d) => dinners.has(d - 1));
  if (n <= after.length) return new Set(spreadDays(after, n));
  return new Set([...after, ...spreadDays(all.filter((d) => !dinners.has(d - 1)), n - after.length)]);
}

/** Is this meal left out of the plan on this day (day `day` of the plan, on `date`)? */
export function mealOff(w: WeekPrefs | undefined, meal: CountedMeal, day: number, date: ISODate): boolean {
  if (!w) return false;
  if (meal === 'dinner' && w.noDinner?.includes(date)) return true;
  const on = mealDays(w, meal);
  return !!on && !on.has(day);
}

/**
 * Is part of this day's food left to the household (a meal not planned, a night out)? Then the day's calorie and
 * produce checks are skipped: the planner can't see what's eaten elsewhere. A day without the smoothie is still whole.
 */
export function partOfDayOff(w: WeekPrefs | undefined, day: number, date: ISODate): boolean {
  if (!w) return false;
  return (['breakfast', 'lunch', 'dinner', 'snack'] as const).some((m) => mealOff(w, m, day, date));
}

/** True when the answers change nothing, so the plan needn't store them. */
export function isUsualWeek(w?: WeekPrefs): boolean {
  return !w || (!w.away?.length && !w.guests && !w.mealsOff?.length && !w.noDinner?.length && planDays(w) === WEEK_DAYS
    && COUNTED_MEALS.every((m) => mealCount(w, m) === WEEK_DAYS));
}

/** A count for a plan of `to` days from one for `from` days: every day stays every day, otherwise in proportion. */
export function scaleCount(n: number | undefined, from: number, to: number): number | undefined {
  if (n === undefined || n >= from) return undefined;
  return Math.min(to, Math.max(n > 0 ? 1 : 0, Math.round((n * to) / from)));
}

/** Meal counts for a plan of `to` days from counts for `from` days (the usual week is 7). */
export function scaleCounts(c: MealCounts | undefined, from: number, to: number): MealCounts {
  const out: MealCounts = {};
  for (const m of COUNTED_MEALS) {
    const n = scaleCount(c?.[m], from, to);
    if (n !== undefined) out[m] = n;
  }
  return out;
}

/** The answers in today's form: an older plan's meals off and nights out become meal counts. */
export function withMealCounts(w: WeekPrefs): WeekPrefs {
  if (!w.mealsOff?.length && !w.noDinner?.length) return w;
  const { mealsOff, noDinner, ...rest } = w;
  const days = planDays(w);
  const counts: MealCounts = { ...w.mealCounts };
  for (const m of mealsOff ?? []) counts[m] = 0;
  const nights = noDinner?.length ?? 0;
  if (nights && counts.dinner !== 0) counts.dinner = Math.max(0, (counts.dinner ?? days) - nights);
  return { ...rest, mealCounts: counts };
}

/** The household's usual week (Settings) as answers for a plan of `days` days: its meal counts, scaled to the plan. */
export function usualWeek(s: Pick<Settings, 'usualMealCounts'>, days: number = WEEK_DAYS): WeekPrefs {
  const mealCounts = scaleCounts(s.usualMealCounts, WEEK_DAYS, days);
  return {
    ...(Object.keys(mealCounts).length ? { mealCounts } : {}),
    ...(days !== WEEK_DAYS ? { days } : {})
  };
}
