import { describe, expect, it } from 'vitest';
import { allowed, buildPlan, makeContext, rankCandidates, REPEAT_LIMIT, TOTAL_LIMIT } from './planner';
import { makePrices } from './kitchen';
import { STARTER_RECIPES } from './starter';
import { DEFAULT_SETTINGS, type PantryItem, type Recipe } from './types';

const have = (...names: string[]): PantryItem[] => names.map((name) => ({ id: name, name }));

const r = (id: string, meals: Recipe['meals'], ingredients: string[], extra: Partial<Recipe> = {}): Recipe =>
  ({ id, title: id, meals, servings: 4, ingredients, steps: [], ...extra });

describe('buildPlan', () => {
  it('fills every chosen meal for every day from the starter recipes', () => {
    const ctx = makeContext(STARTER_RECIPES, [], { ...DEFAULT_SETTINGS, meals: ['breakfast', 'lunch', 'dinner', 'snack'] });
    const slots = buildPlan(ctx, 7, [], 1);
    expect(slots).toHaveLength(28);
    for (const s of slots) {
      expect(s.recipeId).not.toBeNull();
      expect(ctx.recipes.get(s.recipeId!)!.meals).toContain(s.meal);
    }
  });

  it('keeps repeats within the weekly limits', () => {
    const ctx = makeContext(STARTER_RECIPES, have('rice', 'eggs', 'milk', 'chicken', 'tortillas'), DEFAULT_SETTINGS);
    for (const seed of [1, 2, 3, 4, 5]) {
      const slots = buildPlan(ctx, 7, [], seed);
      const counts = new Map<string, number>();
      for (const s of slots) counts.set(`${s.meal}:${s.recipeId}`, (counts.get(`${s.meal}:${s.recipeId}`) ?? 0) + 1);
      for (const [k, n] of counts) expect(n).toBeLessThanOrEqual(REPEAT_LIMIT[k.split(':')[0] as 'dinner']);
      const mains = new Map<string, number>();
      for (const s of slots) if (s.meal === 'lunch' || s.meal === 'dinner') mains.set(s.recipeId!, (mains.get(s.recipeId!) ?? 0) + 1);
      for (const n of mains.values()) expect(n).toBeLessThanOrEqual(TOTAL_LIMIT);
    }
  });

  it('prefers recipes that use the pantry', () => {
    const recipes = [r('tacos', ['dinner'], ['1 lb ground beef', '8 tortillas', '1 cup cheddar']), r('stirfry', ['dinner'], ['1 lb chicken', '2 cups rice', '1 bag frozen vegetables'])];
    const ctx = makeContext(recipes, have('chicken', 'rice', 'frozen vegetables'), { ...DEFAULT_SETTINGS, meals: ['dinner'] });
    const slots = buildPlan(ctx, 1, [], 1);
    expect(slots[0]!.recipeId).toBe('stirfry');
  });

  it('leaves kept meals alone when shuffling', () => {
    const ctx = makeContext(STARTER_RECIPES, [], DEFAULT_SETTINGS);
    const first = buildPlan(ctx, 7, [], 1);
    const keep = first.map((s, i) => (i === 3 ? { ...s, recipeId: 'chiliMac', kept: true } : s));
    const next = buildPlan(ctx, 7, keep, 99);
    expect(next[3]).toEqual({ ...first[3], recipeId: 'chiliMac', kept: true });
  });

  it('leaves a slot empty when no recipe fits', () => {
    const ctx = makeContext([r('pancakes', ['breakfast'], ['1 cup flour'])], [], { ...DEFAULT_SETTINGS, meals: ['dinner'] });
    expect(buildPlan(ctx, 2, [], 1).map((s) => s.recipeId)).toEqual([null, null]);
  });
});

describe('avoid list', () => {
  const settings = { ...DEFAULT_SETTINGS, avoid: ['peanut', 'egg'] };
  it('keeps out recipes with an avoided food, whole words only', () => {
    expect(allowed(r('pb', ['snack'], ['2 tbsp peanut butter']), 'snack', settings)).toBe(false);
    expect(allowed(r('omelet', ['breakfast'], ['4 eggs']), 'breakfast', settings)).toBe(false);
    expect(allowed(r('parm', ['dinner'], ['1 eggplant']), 'dinner', settings)).toBe(true);
  });
  it('is never planned', () => {
    const ctx = makeContext(STARTER_RECIPES, [], { ...settings, meals: ['breakfast', 'lunch', 'dinner', 'snack'] });
    for (const s of buildPlan(ctx, 7, [], 7)) {
      if (s.recipeId) expect(allowed(ctx.recipes.get(s.recipeId)!, s.meal, settings)).toBe(true);
    }
  });
});

describe('rankCandidates', () => {
  const settings = { ...DEFAULT_SETTINGS, meals: ['dinner' as const] };
  const planned = [{ day: 0, meal: 'dinner' as const, recipeId: 'a', kept: true }];

  it('favors recipes that share what the week already buys', () => {
    const recipes = [r('a', ['dinner'], ['1 lb chicken', '1 cup rice']), r('b', ['dinner'], ['1 lb salmon', '1 bunch asparagus']), r('d', ['dinner'], ['1 lb chicken', '1 head broccoli'])];
    const ranked = rankCandidates({ day: 2, meal: 'dinner' }, planned, makeContext(recipes, [], settings));
    expect(ranked.map((c) => c.recipe.id).indexOf('d')).toBeLessThan(ranked.map((c) => c.recipe.id).indexOf('b'));
  });

  it('favors favorites', () => {
    const recipes = [r('a', ['dinner'], ['1 lb ground beef']), r('b', ['dinner'], ['1 lb salmon']), r('c', ['dinner'], ['1 lb tofu'], { favorite: true })];
    expect(rankCandidates({ day: 2, meal: 'dinner' }, planned, makeContext(recipes, [], settings))[0]!.recipe.id).toBe('c');
  });

  it('counts the cash each choice adds at the till', () => {
    // 1 lb ground beef ($5.49) + 1 onion ($0.60); the rice is at home.
    const ctx = makeContext([r('a', ['dinner'], ['1 lb ground beef', '1 cup rice', '1 yellow onion'])], have('rice'), settings);
    expect(rankCandidates({ day: 0, meal: 'dinner' }, [], ctx)[0]).toMatchObject({ have: 1, cents: 549 + 60, expiring: [] });
  });

  it('counts a second use of a pack already bought as free', () => {
    const recipes = [r('a', ['dinner'], ['1/2 lb ground beef']), r('b', ['dinner'], ['1/2 lb ground beef'])];
    const ctx = makeContext(recipes, [], settings);
    expect(rankCandidates({ day: 2, meal: 'dinner' }, planned, ctx).find((c) => c.recipe.id === 'b')!.cents).toBe(0);
  });

  it('uses food that is about to go off, while it is still good', () => {
    const recipes = [r('spinachPasta', ['dinner'], ['5 oz baby spinach', '1 lb penne']), r('plain', ['dinner'], ['1 lb penne'])];
    const pantry: PantryItem[] = [{ id: 's', name: 'baby spinach', qty: 5, unit: 'oz', expires: '2026-12-08' }];
    const ctx = makeContext(recipes, pantry, settings, makePrices([]), '2026-12-06');
    expect(rankCandidates({ day: 1, meal: 'dinner' }, [], ctx)[0]).toMatchObject({ recipe: { id: 'spinachPasta' }, expiring: ['baby spinach'] });
    expect(rankCandidates({ day: 3, meal: 'dinner' }, [], ctx).find((c) => c.recipe.id === 'spinachPasta')!.expiring).toEqual([]);
  });

  it('follows your prices', () => {
    const recipes = [r('beef', ['dinner'], ['1 lb ground beef']), r('chicken', ['dinner'], ['1 lb ground turkey'])];
    const turkey = makeContext(recipes, [], settings).parts.get('chicken')![0]!.food!;
    const cheapTurkey = makePrices(turkey.packs.map((p) => ({ key: `${turkey.id}:${p.qty}`, cents: 100 })));
    expect(rankCandidates({ day: 0, meal: 'dinner' }, [], makeContext(recipes, [], settings, cheapTurkey))[0]!.recipe.id).toBe('chicken');
  });
});

describe('buildPlan and cooking', () => {
  it('keeps cooked meals when shuffling', () => {
    const ctx = makeContext(STARTER_RECIPES, [], DEFAULT_SETTINGS);
    const first = buildPlan(ctx, 7, [], 1);
    const cooked = first.map((s, i) => (i === 0 ? { ...s, cooked: true } : s));
    expect(buildPlan(ctx, 7, cooked, 5)[0]).toEqual(cooked[0]);
  });
});
