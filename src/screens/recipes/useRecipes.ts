// Live recipe data for the recipe screens.
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { db } from '../../data/db';
import { useIngredients } from '../../data/hooks';
import { isDeleted, recipeCards, type RecipeCard } from '../../data/recipes';
import type { Recipe } from '../../data/schema';

/** Every recipe that isn't deleted. */
export function useRecipeCards(): RecipeCard[] | undefined {
  const ings = useIngredients();
  const data = useLiveQuery(async () => {
    const [recipes, lines, prices, ratings] = await Promise.all([
      db.recipes.filter((r) => !isDeleted(r)).toArray(), db.recipeIngredients.toArray(), db.prices.toArray(), db.ratings.toArray()
    ]);
    return { recipes, lines, prices, ratings };
  });
  return useMemo(
    () => (data && ings ? recipeCards(data.recipes, data.lines, ings.byId, data.prices, data.ratings) : undefined),
    [data, ings]
  );
}

/** Deleted starter recipes, by title, for the list's "Deleted" section. */
export function useDeletedRecipes(): Recipe[] | undefined {
  return useLiveQuery(async () => (await db.recipes.filter(isDeleted).toArray()).sort((a, b) => a.title.localeCompare(b.title)));
}
