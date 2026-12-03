// Live recipe data for the recipe screens.
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { db } from '../../data/db';
import { useIngredients } from '../../data/hooks';
import { recipeCards, type RecipeCard } from '../../data/recipes';

export function useRecipeCards(): RecipeCard[] | undefined {
  const ings = useIngredients();
  const data = useLiveQuery(async () => {
    const [recipes, lines, prices, ratings] = await Promise.all([
      db.recipes.toArray(), db.recipeIngredients.toArray(), db.prices.toArray(), db.ratings.toArray()
    ]);
    return { recipes, lines, prices, ratings };
  });
  return useMemo(
    () => (data && ings ? recipeCards(data.recipes, data.lines, ings.byId, data.prices, data.ratings) : undefined),
    [data, ings]
  );
}
