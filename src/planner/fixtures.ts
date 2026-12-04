// Shared fixtures for planner tests: the real catalog and starter library, and a 500-recipe library for the benchmark.
import type { Catalog } from '../catalog/build';
import catalogJson from '../catalog/catalog.json';
import type { Library } from '../catalog/library';
import libraryJson from '../catalog/starter-library.json';
import type { Recipe, RecipeIngredient, Settings } from '../data/schema';
import { defaultSettings } from './defaults';
import { rng, type PlannerInput } from './engine';

export const catalog = catalogJson as unknown as Catalog;
export const library = libraryJson as unknown as Library;

/** A fake clock: each reading advances 1 ms, so a run's length (and result) doesn't depend on the machine. */
export function fakeClock(step = 1) {
  let t = 0;
  return () => (t += step);
}

export function realInput(over: Partial<PlannerInput> = {}, settings: Settings = defaultSettings()): PlannerInput {
  return {
    startDate: '2026-12-05', seed: 1, settings, ingredients: catalog.ingredients,
    recipes: library.recipes, recipeIngredients: library.recipeIngredients, inventory: [], prices: catalog.prices,
    stores: [{ id: 'store', name: 'Store', sortOrder: 0 }], ratings: [], timeBudgetMs: 400, now: fakeClock(), ...over
  };
}

/**
 * About `n` recipes: the starter library, then copies with quantities nudged ±20% so they cost and weigh differently
 * (a household that imports a lot of recipes).
 */
export function bigLibrary(n: number): { recipes: Recipe[]; recipeIngredients: RecipeIngredient[] } {
  const rand = rng(500);
  const recipes = [...library.recipes];
  const recipeIngredients = [...library.recipeIngredients];
  for (let copy = 1; recipes.length < n; copy++) {
    for (const r of library.recipes) {
      if (recipes.length >= n) break;
      const id = `${r.id}~${copy}`;
      recipes.push({ ...r, id, title: `${r.title} (${copy + 1})`, source: 'user' });
      const k = 0.8 + rand() * 0.4;
      for (const l of library.recipeIngredients) {
        if (l.recipeId === r.id) recipeIngredients.push({ ...l, id: `${l.id}~${copy}`, recipeId: id, qtyBase: l.qtyBase * k });
      }
    }
  }
  return { recipes, recipeIngredients };
}
