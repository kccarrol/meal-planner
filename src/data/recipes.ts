// Recipe helpers for the Recipes screen (PLAN M4).
import type { MealPlannerDB } from './db';
import type { Id, MealType, Recipe } from './schema';

export const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_TYPE_LABEL: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

/** Meal types in the fixed order breakfast → snack, without repeats. */
export function sortMealTypes(types: MealType[]): MealType[] {
  return MEAL_TYPES.filter((t) => types.includes(t));
}

/** "Lunch · Dinner" */
export function mealTypesText(types: MealType[]): string {
  return sortMealTypes(types).map((t) => MEAL_TYPE_LABEL[t]).join(' · ');
}

/**
 * Set which meals a recipe can be planned for. A recipe needs at least one.
 * Changing a starter recipe makes it the user's own (source 'user'), so library updates won't overwrite it.
 */
export async function setMealTypes(db: MealPlannerDB, recipeId: Id, types: MealType[]): Promise<void> {
  const mealTypes = sortMealTypes(types);
  if (mealTypes.length === 0) throw new Error('A recipe needs at least one meal type.');
  const r = await db.recipes.get(recipeId);
  if (!r) throw new Error(`No recipe ${recipeId}`);
  if (sortMealTypes(r.mealTypes).join() === mealTypes.join()) return;
  const changes: Partial<Recipe> = { mealTypes };
  if (r.source === 'starter') changes.source = 'user';
  await db.recipes.update(recipeId, changes);
}
