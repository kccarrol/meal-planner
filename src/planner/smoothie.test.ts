// Daily smoothie (Settings › Daily smoothie) on the real catalog and starter library.
import { describe, expect, it } from 'vitest';
import type { Catalog } from '../catalog/build';
import catalogJson from '../catalog/catalog.json';
import { isDaycareLunch, libraryFacts, type Library } from '../catalog/library';
import libraryJson from '../catalog/starter-library.json';
import type { Ingredient } from '../data/schema';
import { defaultSettings } from './defaults';
import { plan } from './engine';

const catalog = catalogJson as unknown as Catalog;
const library = libraryJson as unknown as Library;
const byId = new Map<string, Ingredient>(catalog.ingredients.map((i) => [i.id, i]));
const facts = libraryFacts(library, byId);
const recipe = (id: string) => library.recipes.find((r) => r.id === id)!;

function run(dailySmoothie: boolean, seed = 1) {
  const settings = defaultSettings();
  settings.dailySmoothie = dailySmoothie;
  return plan({
    startDate: '2026-12-05', seed, settings, ingredients: catalog.ingredients,
    recipes: library.recipes, recipeIngredients: library.recipeIngredients, inventory: [], prices: catalog.prices,
    stores: [{ id: 'store', name: 'Store', sortOrder: 0 }], ratings: [], timeBudgetMs: 400,
    now: (() => { let t = 0; return () => (t += 1); })()
  });
}

describe('daily smoothie', () => {
  const on = run(true);
  const smoothies = on.meals.filter((m) => m.slot.smoothie);

  it('plans one smoothie every day, right after breakfast', () => {
    expect(smoothies.map((m) => m.slot.day)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (const m of smoothies) {
      const breakfast = on.meals.find((x) => x.slot.day === m.slot.day && x.slot.mealType === 'breakfast')!;
      expect(m.slot.order).toBeGreaterThan(breakfast.slot.order);
    }
  });

  it('uses only smoothie recipes there, and keeps them out of the regular snack', () => {
    for (const m of smoothies) expect(recipe(m.recipeId).mealTypes).toEqual(['smoothie']);
    for (const m of on.meals.filter((x) => x.slot.mealType === 'snack' && !x.slot.smoothie)) {
      expect(recipe(m.recipeId).mealTypes).not.toContain('smoothie');
    }
  });

  it('every smoothie is nut-free and everyone, toddler included, gets a portion', () => {
    for (const m of smoothies) {
      expect(facts.get(m.recipeId)!.nutFree).toBe(true);
      expect(m.portions.map((p) => p.personId).sort()).toEqual(['adult1', 'adult2', 'toddler']);
    }
    const toddler = smoothies[0]!.portions.find((p) => p.personId === 'toddler')!.servings;
    const adult = smoothies[0]!.portions.find((p) => p.personId === 'adult2')!.servings;
    expect(toddler).toBeLessThan(adult / 2);
  });

  it('still meets every hard rule, including calories for the toddler', () => {
    expect(on.evaluation.violations).toEqual([]);
    for (const seed of [2, 3]) expect(run(true, seed).evaluation.violations).toEqual([]);
  });

  it('turned off, there are no smoothie slots, and smoothies are still never the snack', () => {
    const off = run(false);
    expect(off.meals.some((m) => m.slot.smoothie)).toBe(false);
    expect(off.meals.some((m) => recipe(m.recipeId).mealTypes.includes('smoothie'))).toBe(false);
    expect(off.evaluation.violations).toEqual([]);
  });

  it('smoothies are never daycare lunches', () => {
    for (const r of library.recipes.filter((x) => x.mealTypes.includes('smoothie'))) {
      expect(isDaycareLunch(r, facts.get(r.id)!, byId)).toBe(false);
    }
  });
});

describe('smoothie recipe steps', () => {
  // The planner sizes the smoothie for the household (about 2½ servings a morning for this family), so the steps
  // must work per serving rather than name a fixed number of packs.
  it('are written per serving', () => {
    for (const r of library.recipes.filter((x) => x.mealTypes.includes('smoothie'))) {
      const text = r.steps.join(' ');
      expect(text, r.id).toMatch(/one bag per serving/);
      expect(text, r.id).not.toMatch(/\d+ freezer packs|one pack/);
    }
  });
});
