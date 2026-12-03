import { afterEach, describe, expect, it } from 'vitest';
import type { Catalog } from '../catalog/build';
import catalogJson from '../catalog/catalog.json';
import type { Library } from '../catalog/library';
import libraryJson from '../catalog/starter-library.json';
import { recipeFacts } from '../domain/nutrition';
import { MealPlannerDB } from './db';
import {
  checkLines, deleteRecipe, draftErrors, draftFrom, EMPTY_DRAFT, filterRecipes, formatMinutes, pantryMarks, recipeCards,
  restoreStarter, saveRecipe, servingCostCents, setRating, unitPrices, type RecipeDraft
} from './recipes';
import type { Ingredient, InventoryLot } from './schema';
import { seedDatabase } from './seed';

const catalog = catalogJson as unknown as Catalog;
const library = libraryJson as unknown as Library;
const byId = new Map<string, Ingredient>(catalog.ingredients.map((i) => [i.id, i]));

let n = 0;
const opened: MealPlannerDB[] = [];
afterEach(async () => { for (const d of opened.splice(0)) await d.delete(); });
const seeded = async () => {
  const d = new MealPlannerDB(`m4-${Date.now()}-${n++}`);
  opened.push(d);
  await seedDatabase(d, async () => ({ catalog, library }), { catalog: 1, library: 1 });
  return d;
};
const cards = () => recipeCards(library.recipes, library.recipeIngredients, byId, catalog.prices, []);

const pbToast: RecipeDraft = {
  ...EMPTY_DRAFT,
  title: 'Peanut butter banana toast',
  mealTypes: ['breakfast', 'snack'],
  servings: 2, activeMin: 5, totalMin: 5,
  lines: ['2 slices whole wheat bread', '2 tbsp peanut butter', '1 banana'],
  steps: ['Toast the bread.', 'Spread with peanut butter and top with sliced banana.']
};

describe('recipe list', () => {
  it('prices a serving from the cheapest price, leaving out staples and optional lines', () => {
    const per = unitPrices(catalog.prices);
    for (const c of cards()) {
      expect(c.costCents).toBeGreaterThan(0);
      expect(c.costCents).toBeLessThan(600);          // no starter serving over $6
    }
    const oats = library.recipes.find((r) => r.id === 'overnightOats')!;
    const lines = library.recipeIngredients.filter((l) => l.recipeId === oats.id);
    const manual = lines.filter((l) => !l.optional && byId.get(l.ingredientId!)!.trackMode === 'quantity')
      .reduce((t, l) => t + per.get(l.ingredientId!)! * l.qtyBase, 0) / oats.servings;
    expect(servingCostCents(oats, lines, byId, per)).toBeCloseTo(manual, 6);
  });

  it('filters by meal, cuisine, time, packable and nut-free, and searches titles', () => {
    const all = cards();
    expect(all).toHaveLength(60);
    expect(filterRecipes(all, { mealType: 'dinner' }).length).toBeGreaterThanOrEqual(26);   // some lunches also suit dinner
    expect(filterRecipes(all, { cuisine: 'mexican' }).every((c) => c.recipe.cuisine === 'mexican')).toBe(true);
    expect(filterRecipes(all, { maxActiveMin: 15 }).every((c) => c.recipe.activeMin <= 15)).toBe(true);
    const lunches = filterRecipes(all, { mealType: 'lunch', packable: true, nutFree: true });
    expect(lunches.length).toBeGreaterThanOrEqual(10);
    expect(lunches.every((c) => c.facts.nutFree && c.recipe.packable)).toBe(true);
    expect(filterRecipes(all, { q: 'OATS' }).map((c) => c.recipe.id)).toContain('overnightOats');
  });

  it('favorites and "don’t plan this" come from ratings', () => {
    const rated = recipeCards(library.recipes, library.recipeIngredients, byId, catalog.prices, [
      { recipeId: 'overnightOats', rating: 'fav', cookedCount: 3 },
      { recipeId: library.recipes[1]!.id, rating: 'dislike', cookedCount: 0 }
    ]);
    expect(filterRecipes(rated, { favorites: true }).map((c) => c.recipe.id)).toEqual(['overnightOats']);
    expect(filterRecipes(rated, { hideDisliked: true })).toHaveLength(59);
  });

  it('formats times', () => {
    expect(formatMinutes(10)).toBe('10 min');
    expect(formatMinutes(75)).toBe('1 h 15 min');
    expect(formatMinutes(480)).toBe('8 h');
  });
});

describe('pantry marks on ingredient lines', () => {
  const lot = (x: Partial<InventoryLot> & { ingredientId: string }): InventoryLot =>
    ({ id: x.ingredientId + Math.random(), qtyBase: 100, location: 'fridge', addedAt: '2026-12-01', frozen: false, expiryEstimated: true, ...x }) as InventoryLot;
  it('marks have, use soon (soonest wins) and low; ignores used-up and "out"', () => {
    const m = pantryMarks([
      lot({ ingredientId: 'eggs', expiresAt: '2026-12-20' }),
      lot({ ingredientId: 'milk', expiresAt: '2026-12-20' }),
      lot({ ingredientId: 'milk', expiresAt: '2026-12-06' }),
      lot({ ingredientId: 'salt', qtyBase: 0, status: 'low' }),
      lot({ ingredientId: 'cumin', qtyBase: 0, status: 'out' }),
      lot({ ingredientId: 'rice', qtyBase: 0 })
    ], '2026-12-05', 3);
    expect(m.get('eggs')).toEqual({ kind: 'have' });
    expect(m.get('milk')).toEqual({ kind: 'soon', days: 1 });
    expect(m.get('salt')).toEqual({ kind: 'low' });
    expect(m.has('cumin')).toBe(false);
    expect(m.has('rice')).toBe(false);
  });
});

describe('saving recipes', () => {
  it('a new user recipe is saved with computed nutrition and allergens', async () => {
    const d = await seeded();
    const id = await saveRecipe(d, pbToast);
    const r = (await d.recipes.get(id))!;
    expect(r.source).toBe('user');
    expect(r.tags).toContain('mild');
    const lines = await d.recipeIngredients.where('recipeId').equals(id).toArray();
    expect(lines).toHaveLength(3);
    expect(lines.every((l) => l.ingredientId)).toBe(true);
    const f = recipeFacts(r, lines, byId);
    expect(f.verified).toBe(true);
    expect(f.allergens).toEqual(expect.arrayContaining(['peanut', 'wheat']));
    expect(f.nutFree).toBe(false);
    // 1 slice bread + 1 tbsp peanut butter + ½ banana ≈ 80 + 95 + 52 kcal
    expect(f.perServing.kcal).toBeGreaterThan(200);
    expect(f.perServing.kcal).toBeLessThan(260);
    expect(f.perServing.proteinG).toBeGreaterThan(5);
  });

  it('an unmatched line saves but leaves the recipe unchecked for nuts', async () => {
    const d = await seeded();
    const id = await saveRecipe(d, { ...pbToast, title: 'Mystery toast', lines: ['2 slices whole wheat bread', '1 tbsp zorblax spread'] });
    const lines = await d.recipeIngredients.where('recipeId').equals(id).toArray();
    const f = recipeFacts((await d.recipes.get(id))!, lines, byId);
    expect(f.verified).toBe(false);
    expect(f.nutFree).toBe(false);
    expect(checkLines(['1 tbsp zorblax spread', '2 slices whole wheat bread'], catalog.ingredients).map((c) => c.issue))
      .toEqual(['unmatched', undefined]);
  });

  it('refuses a draft with no name, meal, or ingredients', async () => {
    expect(draftErrors({ ...EMPTY_DRAFT })).toEqual(['Give the recipe a name.', 'Add at least one ingredient.']);
    expect(draftErrors({ ...pbToast, mealTypes: [], totalMin: 1 })).toHaveLength(2);
    const d = await seeded();
    await expect(saveRecipe(d, EMPTY_DRAFT)).rejects.toThrow('Give the recipe a name.');
  });

  it('editing a starter recipe makes a user copy that a library update keeps; restore brings the original back', async () => {
    const d = await seeded();
    const starter = (await d.recipes.get('overnightOats'))!;
    const lines = await d.recipeIngredients.where('recipeId').equals('overnightOats').toArray();
    const draft = draftFrom(starter, lines);
    expect(draft.lines).toEqual(lines.map((l) => l.rawText));
    await setRating(d, 'overnightOats', 'fav');
    await saveRecipe(d, { ...draft, title: 'Our overnight oats', servings: 6 }, 'overnightOats');

    const edited = (await d.recipes.get('overnightOats'))!;
    expect(edited).toMatchObject({ title: 'Our overnight oats', servings: 6, source: 'user', starterId: 'overnightOats' });
    expect((await d.ratings.get('overnightOats'))?.rating).toBe('fav');          // same id, so the rating stays

    await seedDatabase(d, async () => ({ catalog, library }), { catalog: 1, library: 2 });
    expect((await d.recipes.get('overnightOats'))!.title).toBe('Our overnight oats');

    expect(await restoreStarter(d, 'overnightOats', async () => library)).toBe(true);
    expect(await d.recipes.get('overnightOats')).toEqual(starter);
    expect(await d.recipeIngredients.where('recipeId').equals('overnightOats').count()).toBe(lines.length);
  });

  it('the spicy switch replaces mild, and other tags are kept', async () => {
    const d = await seeded();
    const s = (await d.recipes.get('overnightOats'))!;
    const lines = await d.recipeIngredients.where('recipeId').equals(s.id).toArray();
    await saveRecipe(d, { ...draftFrom(s, lines), spicy: true }, s.id);
    const tags = (await d.recipes.get(s.id))!.tags;
    expect(tags).toContain('spicy');
    expect(tags).not.toContain('mild');
    expect(tags).toContain('make-ahead');
  });

  it('deletes only the user’s own recipes', async () => {
    const d = await seeded();
    const id = await saveRecipe(d, pbToast);
    await setRating(d, id, 'fav');
    await deleteRecipe(d, id);
    expect(await d.recipes.get(id)).toBeUndefined();
    expect(await d.recipeIngredients.where('recipeId').equals(id).count()).toBe(0);
    expect(await d.ratings.get(id)).toBeUndefined();
    await deleteRecipe(d, 'overnightOats');
    expect(await d.recipes.get('overnightOats')).toBeDefined();
  });

  it('rating keeps the cooked count', async () => {
    const d = await seeded();
    await d.ratings.put({ recipeId: 'overnightOats', rating: 'neutral', cookedCount: 4 });
    await setRating(d, 'overnightOats', 'dislike');
    expect(await d.ratings.get('overnightOats')).toEqual({ recipeId: 'overnightOats', rating: 'dislike', cookedCount: 4 });
  });
});
