// Sunday prep (DESIGN §4a): what can be made ahead on Sunday for the weekdays. It's a view of the plan.
// Each item must still be good on the day it's eaten (the recipe's leftover shelf life, counted from Sunday).
import type { ISODate, PlannedMeal, Recipe } from '../data/schema';
import { addDays, daysBetween, shortDay, weekdayOf } from '../domain/dates';

export interface PrepItem {
  recipeId: string;
  title: string;
  dates: ISODate[];        // days it's eaten
  servings: number;        // total servings to make
  why: 'make-ahead' | 'packed lunch' | 'smoothie packs';
}

const WEEKDAYS = new Set(['mon', 'tue', 'wed', 'thu', 'fri']);

/** Make-ahead breakfasts and snacks, packed lunches and smoothie packs eaten Mon–Fri, grouped by recipe. */
export function sundayPrep(meals: PlannedMeal[], recipes: Map<string, Recipe>, startDate: ISODate): { sunday: ISODate; items: PrepItem[] } {
  // the plan's Sunday: the first one on or after the start of the week
  let sunday = startDate;
  while (weekdayOf(sunday) !== 'sun') sunday = addDays(sunday, 1);
  return { sunday, items: prepFor(meals, recipes, sunday) };
}

/** One prep session for each Sunday in the plan (a two-week plan has two), each for the Mon–Fri after it. */
export function sundayPreps(meals: PlannedMeal[], recipes: Map<string, Recipe>, startDate: ISODate, lastDay: ISODate): { sunday: ISODate; items: PrepItem[] }[] {
  const out: { sunday: ISODate; items: PrepItem[] }[] = [];
  for (let { sunday } = sundayPrep([], recipes, startDate); sunday < lastDay; sunday = addDays(sunday, 7)) {
    const items = prepFor(meals, recipes, sunday);
    if (items.length) out.push({ sunday, items });
  }
  return out;
}

function prepFor(meals: PlannedMeal[], recipes: Map<string, Recipe>, sunday: ISODate): PrepItem[] {
  const friday = addDays(sunday, 5);
  const items = new Map<string, PrepItem>();
  for (const m of meals) {
    if (m.kind !== 'recipe' || !m.recipeId || !WEEKDAYS.has(weekdayOf(m.date)) || m.date < sunday || m.date > friday) continue;
    const r = recipes.get(m.recipeId);
    if (!r) continue;
    const why: PrepItem['why'] | undefined = m.smoothie || r.mealTypes.includes('smoothie') ? 'smoothie packs'
      : r.tags.includes('make-ahead') || r.tags.includes('batch') ? 'make-ahead'
      : m.packed ? 'packed lunch' : undefined;
    if (!why) continue;
    // smoothie packs live in the freezer; everything else must keep in the fridge until it's eaten
    if (why !== 'smoothie packs' && daysBetween(sunday, m.date) > r.leftoverShelfLifeDays) continue;
    const it = items.get(r.id) ?? { recipeId: r.id, title: r.title, dates: [], servings: 0, why };
    if (!it.dates.includes(m.date)) it.dates.push(m.date);
    it.servings += m.servings;
    items.set(r.id, it);
  }
  return [...items.values()].sort((a, b) => a.dates[0]!.localeCompare(b.dates[0]!) || a.title.localeCompare(b.title));
}

/** "Mon", "Mon and Tue", "Mon, Wed and Fri". */
export function dayList(dates: ISODate[]): string {
  const names = [...dates].sort().map(shortDay);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
