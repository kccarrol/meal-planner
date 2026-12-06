// The plan as a list of the week's meals (PLAN-25): grouped by meal, each dish once with how many times it's eaten.
// Meals aren't tied to days: dishes to eat sooner (their food goes off before the week ends) come first in each group.
import type { PlannedMeal } from '../data/schema';

export type MealListCategory = 'dinner' | 'lunch' | 'daycare' | 'breakfast' | 'smoothie' | 'snack';

export const CATEGORY_LABEL: Record<MealListCategory, string> = {
  dinner: 'Dinners', lunch: 'Lunches', daycare: 'Daycare lunches', breakfast: 'Breakfasts', smoothie: 'Smoothies', snack: 'Snacks'
};
const ORDER: MealListCategory[] = ['dinner', 'lunch', 'daycare', 'breakfast', 'smoothie', 'snack'];

export interface MealListRow {
  key: string;
  recipeId?: string;
  leftovers: boolean;
  /** Times it's eaten this week at this kind of meal. */
  count: number;
  /** Of those, how many are settled (made, skipped or eaten out): the rest are still to eat. */
  settled: number;
  /** The meals, earliest first: tapping the row opens the first. */
  mealIds: string[];
  kept: boolean;
  /** Eat sooner: the soonest any of its food goes off, and which food. */
  eatSoon?: { by: string; names: string[] };
}

export interface MealListGroup { category: MealListCategory; label: string; count: number; rows: MealListRow[] }

export function categoryOf(m: PlannedMeal): MealListCategory {
  if (m.smoothie) return 'smoothie';
  if (m.slot === 'lunch') return m.daycare ? 'daycare' : 'lunch';
  return m.slot;
}

/**
 * The week's meals by category: dishes to eat soon first (soonest first), then dishes cooked fresh (most often first,
 * then by title), then leftovers.
 */
export function mealListGroups(meals: PlannedMeal[], titleOf: (recipeId?: string) => string): MealListGroup[] {
  const groups = new Map<MealListCategory, Map<string, MealListRow>>();
  for (const m of [...meals].sort((a, b) => a.date.localeCompare(b.date) || a.slotKey.localeCompare(b.slotKey))) {
    const cat = categoryOf(m);
    const leftovers = m.kind === 'leftover';
    const key = `${cat}:${m.recipeId ?? m.stapleIngredientId ?? m.id}${leftovers ? ':leftovers' : ''}`;
    const rows = groups.get(cat) ?? groups.set(cat, new Map()).get(cat)!;
    const row = rows.get(key) ?? { key, ...(m.recipeId ? { recipeId: m.recipeId } : {}), leftovers, count: 0, settled: 0, mealIds: [], kept: false };
    row.count++;
    if (m.outcome !== 'planned') row.settled++;
    row.mealIds.push(m.id);
    row.kept ||= m.locked;
    if (m.eatSoon && m.outcome === 'planned' && (!row.eatSoon || m.eatSoon.by < row.eatSoon.by)) row.eatSoon = m.eatSoon;
    rows.set(key, row);
  }
  return ORDER.filter((c) => groups.has(c)).map((category) => {
    const soon = (r: MealListRow) => r.eatSoon?.by ?? '9999';
    const rows = [...groups.get(category)!.values()].sort((a, b) =>
      soon(a).localeCompare(soon(b)) || Number(a.leftovers) - Number(b.leftovers) || b.count - a.count || titleOf(a.recipeId).localeCompare(titleOf(b.recipeId)));
    return { category, label: CATEGORY_LABEL[category], count: rows.reduce((t, r) => t + r.count, 0), rows };
  });
}
