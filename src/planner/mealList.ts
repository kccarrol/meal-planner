// The plan as a list of meals (PLAN-25): grouped by meal, each dish once with how many times it's eaten, in no
// particular order of days. The walkthrough, the Plan screen and Today all show a plan this way.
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
  /** The meals, the ones still to make first (earliest first): tapping the row opens the first. */
  mealIds: string[];
  /** How many of them are settled (made, or marked not made). */
  done: number;
  kept: boolean;
}

export interface MealListGroup { category: MealListCategory; label: string; count: number; rows: MealListRow[] }

export function categoryOf(m: PlannedMeal): MealListCategory {
  if (m.smoothie) return 'smoothie';
  if (m.slot === 'lunch') return m.daycare ? 'daycare' : 'lunch';
  return m.slot;
}

/** The week's meals by category: dishes cooked fresh first (most often first, then by title), then leftovers. */
export function mealListGroups(meals: PlannedMeal[], titleOf: (recipeId?: string) => string): MealListGroup[] {
  const groups = new Map<MealListCategory, Map<string, MealListRow>>();
  for (const m of [...meals].sort((a, b) => a.date.localeCompare(b.date) || a.slotKey.localeCompare(b.slotKey))) {
    const cat = categoryOf(m);
    const leftovers = m.kind === 'leftover';
    const key = `${cat}:${m.recipeId ?? m.stapleIngredientId ?? m.id}${leftovers ? ':leftovers' : ''}`;
    const rows = groups.get(cat) ?? groups.set(cat, new Map()).get(cat)!;
    const row = rows.get(key) ?? { key, ...(m.recipeId ? { recipeId: m.recipeId } : {}), leftovers, count: 0, mealIds: [], done: 0, kept: false };
    row.count++;
    if (m.outcome === 'planned') row.mealIds.splice(row.count - 1 - row.done, 0, m.id);
    else { row.mealIds.push(m.id); row.done++; }
    row.kept ||= m.locked;
    rows.set(key, row);
  }
  return ORDER.filter((c) => groups.has(c)).map((category) => {
    const rows = [...groups.get(category)!.values()].sort((a, b) =>
      Number(a.leftovers) - Number(b.leftovers) || b.count - a.count || titleOf(a.recipeId).localeCompare(titleOf(b.recipeId)));
    return { category, label: CATEGORY_LABEL[category], count: rows.reduce((t, r) => t + r.count, 0), rows };
  });
}
