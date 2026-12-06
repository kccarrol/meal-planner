import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { init, MealsDB } from './db';
import { STARTER_RECIPES } from './starter';

let n = 0;
const names = () => ({ db: `meals-test-${++n}`, old: `old-test-${n}` });
afterEach(async () => { for (const name of await Dexie.getDatabaseNames()) await Dexie.delete(name); });

describe('init', () => {
  it('starts a new household with the starter recipes', async () => {
    const { db: name, old } = names();
    const db = new MealsDB(name);
    await init(db, old);
    expect(await db.recipes.count()).toBe(STARTER_RECIPES.length);
    expect((await db.settings.get('settings'))!.value.people).toBe(4);
    await init(db, old); // second run changes nothing
    expect(await db.recipes.count()).toBe(STARTER_RECIPES.length);
  });

  it('brings over recipes, favorites, pantry and household from the earlier version', async () => {
    const { db: name, old: oldName } = names();
    const old = new Dexie(oldName);
    old.version(1).stores({ recipes: 'id', recipeIngredients: 'id, recipeId', ratings: 'recipeId', ingredients: 'id', inventoryLots: 'id', prices: 'id', settings: 'key' });
    await old.open();
    await old.table('recipes').bulkAdd([
      { id: 'mine', title: 'Grandma soup', mealTypes: ['dinner', 'lunch'], servings: 6, totalMin: 60, steps: ['Simmer.'], source: 'user' },
      { id: 'gone', title: 'Deleted', mealTypes: ['dinner'], servings: 4, steps: [], source: 'starter', deletedAt: '2026-01-01' },
      { id: 'sm', title: 'Berry smoothie', mealTypes: ['smoothie'], servings: 4, steps: [], source: 'starter' }
    ]);
    await old.table('recipeIngredients').bulkAdd([
      { id: 'mine-10', recipeId: 'mine', rawText: '1 onion' }, { id: 'mine-2', recipeId: 'mine', rawText: '2 carrots' },
      { id: 'sm-0', recipeId: 'sm', rawText: '1 cup berries' }
    ]);
    await old.table('ratings').add({ recipeId: 'mine', rating: 'fav', cookedCount: 0 });
    await old.table('ingredients').bulkAdd([{ id: 'groundBeef', name: 'ground beef' }, { id: 'salt', name: 'salt' }, { id: 'wholeMilk', name: 'whole milk' }]);
    await old.table('inventoryLots').bulkAdd([
      { id: 'l1', ingredientId: 'groundBeef', qtyBase: 680, expiresAt: '2026-12-08' },
      { id: 'l2', ingredientId: 'salt', status: 'have', expiresAt: '2028-01-01' },
      { id: 'l3', ingredientId: 'wholeMilk', status: 'out' }
    ]);
    await old.table('prices').bulkAdd([
      { id: 'p1', ingredientId: 'groundBeef', packageQtyBase: 454, priceCents: 549, source: 'seed-estimate', observedAt: '2026-12-01' },
      { id: 'p2', ingredientId: 'groundBeef', packageQtyBase: 454, priceCents: 499, source: 'receipt', observedAt: '2026-12-02' },
      { id: 'p3', ingredientId: 'groundBeef', packageQtyBase: 454, priceCents: 459, source: 'check-off', observedAt: '2026-12-04' },
      { id: 'p4', ingredientId: 'groundBeef', packageQtyBase: 999, priceCents: 100, source: 'receipt', observedAt: '2026-12-04' }
    ]);
    await old.table('settings').add({ key: 'settings', value: { adults: [{}, {}], kids: [{ includeInPlans: true }, { includeInPlans: false }] } });
    old.close();

    const db = new MealsDB(name);
    await init(db, oldName);
    const recipes = await db.recipes.orderBy('id').toArray();
    expect(recipes.map((r) => r.id)).toEqual(['mine', 'sm']);
    expect(recipes[0]).toMatchObject({ meals: ['dinner', 'lunch'], servings: 6, minutes: 60, ingredients: ['2 carrots', '1 onion'], favorite: true });
    expect(recipes[1]!.meals).toEqual(['snack']);
    const pantry = await db.pantry.orderBy('name').toArray();
    expect(pantry.map(({ id: _, ...p }) => p)).toEqual([
      { name: 'ground beef', qty: 1.5, unit: 'lb', expires: '2026-12-08' },
      { name: 'salt' }
    ]);
    expect(await db.prices.toArray()).toEqual([{ key: 'groundBeef:454', cents: 459 }]);
    expect((await db.settings.get('settings'))!.value.people).toBe(3);
  });
});
