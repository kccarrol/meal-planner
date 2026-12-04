import { afterEach, describe, expect, it } from 'vitest';
import type { Catalog } from '../catalog/build';
import catalogJson from '../catalog/catalog.json';
import type { Library } from '../catalog/library';
import libraryJson from '../catalog/starter-library.json';
import { MealPlannerDB } from './db';
import { deleteRecipe, isActive, restoreRecipe } from './recipes';
import { seedDatabase, type SeedData } from './seed';

const seed: SeedData = { catalog: catalogJson as unknown as Catalog, library: libraryJson as unknown as Library };
let n = 0;
const opened: MealPlannerDB[] = [];
afterEach(async () => { for (const d of opened.splice(0)) await d.delete(); });
const seeded = async () => {
  const d = new MealPlannerDB(`recipes-${Date.now()}-${n++}`);
  opened.push(d);
  await seedDatabase(d, async () => seed, { catalog: 1, library: 1 });
  return d;
};

describe('deleting recipes', () => {
  it('hides a recipe, keeps its ingredient lines, and restores it', async () => {
    const d = await seeded();
    const r = (await d.recipes.toArray())[0]!;
    const lines = await d.recipeIngredients.where('recipeId').equals(r.id).count();
    await deleteRecipe(d, r.id, '2026-12-04');
    expect(isActive((await d.recipes.get(r.id))!)).toBe(false);
    expect((await d.recipes.toArray()).filter(isActive)).toHaveLength(59);
    expect(await d.recipeIngredients.where('recipeId').equals(r.id).count()).toBe(lines);
    await restoreRecipe(d, r.id);
    const back = (await d.recipes.get(r.id))!;
    expect(isActive(back)).toBe(true);
    expect('deletedAt' in back).toBe(false);
  });

  it('a deleted starter recipe stays deleted when the starter library is updated', async () => {
    const d = await seeded();
    const r = (await d.recipes.toArray())[0]!;
    await deleteRecipe(d, r.id, '2026-12-04');
    await d.meta.update('meta', { starterLibraryVersion: 0 });
    await seedDatabase(d, async () => seed, { catalog: 1, library: 1 });
    expect((await d.recipes.get(r.id))!.deletedAt).toBe('2026-12-04');
    expect(await d.recipes.count()).toBe(60);
  });
});
