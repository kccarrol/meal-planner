// Recipes: delete and restore. Deleting is a soft delete (deletedAt), so:
// - a deleted starter recipe stays deleted when a newer starter library is loaded;
// - past and current plans that name the recipe still show it;
// - it can be restored from the Recipes screen.
import type { Id, ISODate, Recipe } from './schema';
import type { MealPlannerDB } from './db';

export const isActive = (r: Recipe) => !r.deletedAt;

export async function deleteRecipe(db: MealPlannerDB, id: Id, today: ISODate): Promise<void> {
  await db.recipes.update(id, { deletedAt: today });
}

export async function restoreRecipe(db: MealPlannerDB, id: Id): Promise<void> {
  // Dexie removes a key when it is updated to undefined.
  await db.recipes.update(id, { deletedAt: undefined });
}
