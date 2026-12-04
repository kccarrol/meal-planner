import { afterEach, describe, expect, it } from 'vitest';
import type { Catalog } from '../catalog/build';
import catalogJson from '../catalog/catalog.json';
import type { Library } from '../catalog/library';
import libraryJson from '../catalog/starter-library.json';
import { MealPlannerDB } from './db';
import { mealTypesText, setMealTypes } from './recipes';
import { seedDatabase, type SeedData } from './seed';

const seed: SeedData = { catalog: catalogJson as unknown as Catalog, library: libraryJson as unknown as Library };
let n = 0;
const opened: MealPlannerDB[] = [];
afterEach(async () => { for (const d of opened.splice(0)) await d.delete(); });
const seeded = async () => {
  const d = new MealPlannerDB(`recipes-${Date.now()}-${n++}`); opened.push(d);
  await seedDatabase(d, async () => seed, { catalog: 1, library: 1 });
  return d;
};

describe('recipe meal types', () => {
  it('lists meal types in breakfast-to-snack order', () => {
    expect(mealTypesText(['dinner', 'lunch'])).toBe('Lunch · Dinner');
  });

  it('saves the chosen meals, makes a starter recipe the user’s own, and survives a library update', async () => {
    const d = await seeded();
    const r = (await d.recipes.where('source').equals('starter').first())!;
    await setMealTypes(d, r.id, ['snack', 'breakfast']);
    expect(await d.recipes.get(r.id)).toMatchObject({ mealTypes: ['breakfast', 'snack'], source: 'user', starterId: r.starterId });
    await seedDatabase(d, async () => seed, { catalog: 1, library: 2 });
    expect((await d.recipes.get(r.id))!.mealTypes).toEqual(['breakfast', 'snack']);
  });

  it('leaves a recipe untouched when nothing changed, and refuses an empty choice', async () => {
    const d = await seeded();
    const r = (await d.recipes.toCollection().first())!;
    await setMealTypes(d, r.id, [...r.mealTypes].reverse());
    expect((await d.recipes.get(r.id))!.source).toBe('starter');
    await expect(setMealTypes(d, r.id, [])).rejects.toThrow('at least one');
  });
});
