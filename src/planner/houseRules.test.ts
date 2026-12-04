// House rules (Settings › House rules) on the real catalog and starter library.
import { describe, expect, it } from 'vitest';
import type { Catalog } from '../catalog/build';
import catalogJson from '../catalog/catalog.json';
import { libraryFacts, type Library } from '../catalog/library';
import libraryJson from '../catalog/starter-library.json';
import type { Ingredient, Settings } from '../data/schema';
import { defaultHouseRules, defaultSettings, withSettingsDefaults } from './defaults';
import { plan, type PlannerInput } from './engine';

const catalog = catalogJson as unknown as Catalog;
const library = libraryJson as unknown as Library;
const byId = new Map<string, Ingredient>(catalog.ingredients.map((i) => [i.id, i]));
const facts = libraryFacts(library, byId);
const recipe = (id: string) => library.recipes.find((r) => r.id === id)!;
const usesTuna = (rid: string) => library.recipeIngredients.some((l) => l.recipeId === rid && l.ingredientId === 'tuna' && !l.optional);
const protein = (rid: string) => recipe(rid).tags.find((t) => t.startsWith('protein:'));

function run(over: Partial<PlannerInput> = {}, settings: Settings = defaultSettings()) {
  return plan({
    startDate: '2026-12-05', seed: 1, settings, ingredients: catalog.ingredients,
    recipes: library.recipes, recipeIngredients: library.recipeIngredients, inventory: [], prices: catalog.prices,
    stores: [{ id: 'store', name: 'Store', sortOrder: 0 }], ratings: [], timeBudgetMs: 400,
    now: (() => { let t = 0; return () => (t += 1); })(), ...over
  });
}

describe('house rules', () => {
  const r = run();

  it('still meets every hard rule from an empty pantry', () => {
    expect(r.evaluation.violations).toEqual([]);
  });

  it('plans tuna in at most one cooked meal a week', () => {
    const tunaMeals = r.meals.filter((m) => m.option.type === 'recipe' && usesTuna(m.recipeId));
    expect(tunaMeals.length).toBeLessThanOrEqual(1);
  });

  it('a cap of 0 keeps tuna out entirely', () => {
    const s = defaultSettings();
    s.houseRules.ingredientWeeklyCaps = [{ ingredientId: 'tuna', maxMealsPerWeek: 0 }];
    const r0 = run({}, s);
    expect(r0.meals.filter((m) => usesTuna(m.recipeId))).toEqual([]);
  });

  it('a kept tuna meal does not count against the cap ("unless you pick it yourself")', () => {
    const locked = {
      '2:lunch:kids': { type: 'recipe' as const, recipeId: 'tunaCrackers' },
      '3:lunch:kids': { type: 'recipe' as const, recipeId: 'tunaCrackers' }
    };
    const rk = run({ locked });
    expect(rk.evaluation.violations.filter((v) => v.message.includes('tuna'))).toEqual([]);
  });

  it('uses at most 2 different lunch and dinner recipes per protein', () => {
    const dishes = new Map<string, Set<string>>();
    for (const m of r.meals) {
      if (m.option.type !== 'recipe' || (m.slot.mealType !== 'lunch' && m.slot.mealType !== 'dinner')) continue;
      const p = protein(m.recipeId);
      if (p) dishes.set(p, (dishes.get(p) ?? new Set()).add(m.recipeId));
    }
    for (const [p, set] of dishes) expect(set.size, p).toBeLessThanOrEqual(2);
  });

  it('gives every dinner a vegetable: in the recipe or as a frozen-veg side', () => {
    for (const m of r.meals.filter((x) => x.slot.mealType === 'dinner')) {
      const veg = facts.get(m.recipeId)!.produceServingsPerServing >= 1;
      expect(veg || r.evaluation.vegSides.has(m.slot.key), m.recipeId).toBe(true);
      if (!veg) expect(m.explanation).toContain('frozen-veg side');
    }
    if (r.evaluation.vegSides.size) {
      expect(r.evaluation.shopping.some((l) => l.ingredientId === 'mixedVeg')).toBe(true);
    }
  });

  it('turning the vegetable rule off adds no sides', () => {
    const s = defaultSettings();
    s.houseRules.vegWithEveryDinner = false;
    expect(run({}, s).evaluation.vegSides.size).toBe(0);
  });

  it('includes an easy weeknight dinner (≤ 20 active minutes)', () => {
    const easy = r.meals.some((m) => m.slot.mealType === 'dinner' && m.slot.capMin !== undefined
      && m.option.type === 'recipe' && recipe(m.recipeId).activeMin <= 20);
    expect(easy).toBe(true);
  });

  it('doesn’t block the plan when no dinner is quick enough for an easy night', () => {
    const slow = library.recipes.map((x) => x.mealTypes.includes('dinner') && x.activeMin <= 20 ? { ...x, activeMin: 21 } : x);
    const r2 = run({ recipes: slow });
    expect(r2.evaluation.violations.filter((v) => v.message.includes('easy night'))).toEqual([]);
  });
});

describe('settings defaults', () => {
  it('fills in house rules and the freezer setting for settings saved before they existed', () => {
    const old = defaultSettings() as Partial<Settings>;
    delete old.houseRules;
    delete old.freezeCookedMeals;
    const s = withSettingsDefaults(old as Settings);
    expect(s.houseRules).toEqual(defaultHouseRules());
    expect(s.freezeCookedMeals).toBe(false);
  });

  it('keeps rules the household changed', () => {
    const s = defaultSettings();
    s.houseRules.proteinMaxDishesPerWeek = 3;
    expect(withSettingsDefaults(s).houseRules.proteinMaxDishesPerWeek).toBe(3);
  });
});
