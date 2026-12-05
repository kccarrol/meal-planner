// Loading the catalog and starter library into a new database, and updating them later.
import { describe, expect, it } from 'vitest';
import { seedDatabase } from './seed';
import { catalog, freshDb, library, seededDb } from './testDb';

const seed = { catalog, library };

describe('seeding the catalog and starter library', () => {
  it('loads everything on first run, then does nothing', async () => {
    const d = freshDb();
    expect(await seedDatabase(d, async () => seed, { catalog: 1, library: 1 })).toEqual({ catalog: true, library: true });
    expect(await d.ingredients.count()).toBe(catalog.ingredients.length);
    expect(await d.recipes.count()).toBe(63);
    expect(await d.recipeIngredients.count()).toBe(library.recipeIngredients.length);
    expect(await seedDatabase(d, async () => { throw new Error('should not load'); }, { catalog: 1, library: 1 })).toEqual({ catalog: false, library: false });
  });

  it('a catalog update keeps ingredients the user edited and prices they entered', async () => {
    const d = await seededDb();
    await d.ingredients.update('rice', { name: 'our rice', userEdited: true });
    await d.prices.update('rice#1', { priceCents: 199, source: 'receipt' });
    await d.meta.update('meta', { catalogVersion: 0 });
    await seedDatabase(d, async () => seed, { catalog: 1, library: 1 });
    expect((await d.ingredients.get('rice'))!.name).toBe('our rice');
    expect((await d.prices.get('rice#1'))!.priceCents).toBe(199);
    expect((await d.ingredients.get('oats'))!.name).toBe('rolled oats');
  });

  it('a library update turns the user’s old smoothie copies (snacks tagged smoothie) into smoothie recipes', async () => {
    const d = await seededDb();
    const old = (await d.recipes.get('berryBananaSmoothie'))!;
    await d.recipes.put({ ...old, id: 'mine', source: 'user', mealTypes: ['snack'], tags: [...old.tags, 'smoothie'] });
    await d.recipes.put({ ...old, id: 'snackOnly', title: 'A snack', source: 'user', mealTypes: ['snack'], tags: ['protein:dairy'] });
    await d.meta.update('meta', { starterLibraryVersion: 0 });
    await seedDatabase(d, async () => seed, { catalog: 1, library: 1 });
    const mine = (await d.recipes.get('mine'))!;
    expect(mine.mealTypes).toEqual(['smoothie']);
    expect(mine.tags).not.toContain('smoothie');
    expect((await d.recipes.get('snackOnly'))!.mealTypes).toEqual(['snack']);
  });
});
