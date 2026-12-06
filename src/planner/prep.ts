// Prep day (DESIGN §4a): what can be made ahead after the shopping trip, for the week. It's a view of the plan.
// Meals aren't tied to days, so this is one list for the week: make-ahead breakfasts and snacks, packed lunches and
// smoothie packs. A dish only goes on it if it keeps (the recipe's leftover shelf life) for when the planner expects
// it to be eaten; smoothie packs live in the freezer.
import type { ISODate, PlannedMeal, Recipe } from '../data/schema';
import { daysBetween } from '../domain/dates';

export interface PrepItem {
  recipeId: string;
  title: string;
  times: number;           // meals it's eaten at
  servings: number;        // total servings to make
  why: 'make-ahead' | 'packed lunch' | 'smoothie packs';
}

/** The week's prep list, grouped by recipe: smoothie packs, then make-ahead dishes, then packed lunches. */
export function weekPrep(meals: PlannedMeal[], recipes: Map<string, Recipe>, prepDay: ISODate): PrepItem[] {
  const items = new Map<string, PrepItem>();
  for (const m of meals) {
    if (m.kind !== 'recipe' || !m.recipeId || m.outcome !== 'planned') continue;
    const r = recipes.get(m.recipeId);
    if (!r) continue;
    const why: PrepItem['why'] | undefined = m.smoothie || r.mealTypes.includes('smoothie') ? 'smoothie packs'
      : r.tags.includes('make-ahead') || r.tags.includes('batch') ? 'make-ahead'
      : m.packed ? 'packed lunch' : undefined;
    if (!why) continue;
    if (why !== 'smoothie packs' && daysBetween(prepDay, m.date) > r.leftoverShelfLifeDays) continue;
    const it = items.get(r.id) ?? { recipeId: r.id, title: r.title, times: 0, servings: 0, why };
    it.times++;
    it.servings += m.servings;
    items.set(r.id, it);
  }
  const rank: Record<PrepItem['why'], number> = { 'smoothie packs': 0, 'make-ahead': 1, 'packed lunch': 2 };
  return [...items.values()].sort((a, b) => rank[a.why] - rank[b.why] || a.title.localeCompare(b.title));
}
