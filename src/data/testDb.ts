// Throwaway databases for tests: each test gets its own, and every one is deleted after the test.
import { afterEach } from 'vitest';
import type { Catalog } from '../catalog/build';
import catalogJson from '../catalog/catalog.json';
import type { Library } from '../catalog/library';
import libraryJson from '../catalog/starter-library.json';
import { MealPlannerDB } from './db';
import type { Ingredient } from './schema';
import { seedDatabase } from './seed';

/** The real catalog and starter library. */
export const catalog = catalogJson as unknown as Catalog;
export const library = libraryJson as unknown as Library;
export const byId = new Map<string, Ingredient>(catalog.ingredients.map((i) => [i.id, i]));

let n = 0;
const opened: MealPlannerDB[] = [];
afterEach(async () => { for (const d of opened.splice(0)) await d.delete(); });

/** An empty database (nothing seeded, no setup). */
export function freshDb(): MealPlannerDB {
  const d = new MealPlannerDB(`test-${Date.now()}-${n++}`);
  opened.push(d);
  return d;
}

/** A database with the catalog and starter library loaded, setup not yet done. */
export async function seededDb(): Promise<MealPlannerDB> {
  const d = freshDb();
  await seedDatabase(d, async () => ({ catalog, library }), { catalog: 1, library: 1 });
  return d;
}
