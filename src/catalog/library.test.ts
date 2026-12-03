import { describe, expect, it } from 'vitest';
import type { Ingredient } from '../data/schema';
import { defaultSettings } from '../planner/defaults';
import { plan } from '../planner/engine';
import type { Catalog } from './build';
import catalogJson from './catalog.json';
import { buildLibrary, isDaycareLunch, libraryFacts, TARGETS, validateLibrary, type Library } from './library';
import { STARTER } from './starter';
import libraryJson from './starter-library.json';

const catalog = catalogJson as unknown as Catalog;
const library = libraryJson as unknown as Library;
const byId = new Map<string, Ingredient>(catalog.ingredients.map((i) => [i.id, i]));
const facts = libraryFacts(library, byId);
const recipe = (id: string) => library.recipes.find((r) => r.id === id)!;

describe('starter library (M2b)', () => {
  const { errors, stats } = validateLibrary(library, catalog.ingredients);

  it('passes validation', () => {
    expect(errors).toEqual([]);
  });

  it('is up to date with starter.ts and the catalog', () => {
    const { problems, ...fresh } = buildLibrary(STARTER, catalog.ingredients);
    expect(problems).toEqual([]);
    expect(fresh).toEqual(library);
  });

  it('meets the PLAN M2b targets', () => {
    expect(library.recipes).toHaveLength(60);
    expect(stats.quickBreakfasts).toBeGreaterThanOrEqual(TARGETS.quickBreakfast);
    expect(stats.daycareLunches.length).toBeGreaterThanOrEqual(TARGETS.daycareLunches);
    expect(stats.leftoverDinners).toBeGreaterThanOrEqual(TARGETS.leftoverDinners);
    expect(stats.weeknightDinners).toBeGreaterThanOrEqual(TARGETS.weeknightDinners);
    for (const c of ['american', 'mexican', 'asian', 'italian-med']) expect(stats.byCuisine[c]).toBeGreaterThanOrEqual(TARGETS.perCuisine);
  });

  it('every line is matched, so allergen facts are verified', () => {
    expect(library.recipeIngredients.filter((l) => l.ingredientId === null)).toEqual([]);
  });

  it('works out nut status from ingredients: peanut toast is not nut-free, sunflower butter sandwiches are', () => {
    expect(facts.get('pbBananaToast')!.nutFree).toBe(false);
    expect(facts.get('sunButterSandwich')!.nutFree).toBe(true);
    expect(isDaycareLunch(recipe('sunButterSandwich'), facts.get('sunButterSandwich')!, byId)).toBe(true);
    expect(stats.daycareLunches).not.toContain('pbBananaToast');
  });

  it('treats honey as fine for the toddler (avoid under 1 only)', () => {
    expect(facts.get('oatBites')!.hazards.some((h) => h.ingredientId === 'honey')).toBe(true);
    expect(validateLibrary(library, catalog.ingredients).errors.some((e) => e.startsWith('oatBites'))).toBe(false);
  });

  it('keeps spicy extras optional', () => {
    const hot = library.recipeIngredients.filter((l) => l.ingredientId === 'hotSauce');
    expect(hot.length).toBeGreaterThan(0);
    for (const l of hot) expect(l.optional).toBe(true);
  });
});

describe('planner on the real catalog and starter library', () => {
  const r = plan({
    startDate: '2026-12-05', seed: 1, settings: defaultSettings(), ingredients: catalog.ingredients,
    recipes: library.recipes, recipeIngredients: library.recipeIngredients, inventory: [], prices: catalog.prices,
    stores: [{ id: 'store', name: 'Store', sortOrder: 0 }], ratings: [], timeBudgetMs: 400,
    now: (() => { let t = 0; return () => (t += 1); })()
  });

  it('meets every hard rule from an empty pantry', () => {
    expect(r.evaluation.violations).toEqual([]);
  });

  it('never plans the same dinner more than twice a week', () => {
    const n = new Map<string, number>();
    for (const m of r.meals) if (m.slot.mealType === 'dinner' && m.option.type === 'recipe') n.set(m.recipeId, (n.get(m.recipeId) ?? 0) + 1);
    expect(Math.max(...n.values())).toBeLessThanOrEqual(2);
  });

  it('daycare lunches are daycare-safe', () => {
    for (const m of r.meals.filter((x) => x.slot.daycare)) {
      expect(isDaycareLunch(recipe(m.recipeId), facts.get(m.recipeId)!, byId), m.recipeId).toBe(true);
    }
  });
});
