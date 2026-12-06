// Load the built catalog and starter library into the on-device database (PLAN M3).
// Runs on every start; does work only when the bundled version is newer than what's stored.
// Rows the user has edited are kept: ingredients with userEdited, prices that aren't seed estimates,
// recipes that aren't starter recipes (an edited starter recipe becomes a user copy in M4), and deleted starter recipes.
import type { Catalog } from '../catalog/build';
import type { Library } from '../catalog/library';
import { ensureMeta, type MealPlannerDB } from './db';

export type SeedData = { catalog: Catalog; library: Library };

/** The JSON files are large, so they load in their own chunk, only when seeding is needed. */
export async function loadSeedData(): Promise<SeedData> {
  const [c, l] = await Promise.all([import('../catalog/catalog.json'), import('../catalog/starter-library.json')]);
  return { catalog: c.default as unknown as Catalog, library: l.default as unknown as Library };
}

export async function seedDatabase(
  db: MealPlannerDB,
  load: () => Promise<SeedData> = loadSeedData,
  versions?: { catalog: number; library: number }
): Promise<{ catalog: boolean; library: boolean }> {
  const meta = await ensureMeta(db);
  const want = versions ?? { catalog: (await import('../catalog/build')).CATALOG_VERSION, library: (await import('../catalog/starter')).STARTER_VERSION };
  const needCatalog = meta.catalogVersion < want.catalog;
  const needLibrary = meta.starterLibraryVersion < want.library;
  if (!needCatalog && !needLibrary) return { catalog: false, library: false };

  const { catalog, library } = await load();
  await db.transaction('rw', [db.ingredients, db.packageSizes, db.prices, db.recipes, db.recipeIngredients, db.meta], async () => {
    if (needCatalog) {
      const edited = new Set((await db.ingredients.filter((i) => i.userEdited).primaryKeys()) as string[]);
      await db.ingredients.bulkPut(catalog.ingredients.filter((i) => !edited.has(i.id)));
      await db.packageSizes.bulkPut(catalog.packageSizes);
      const ownPrices = new Set((await db.prices.filter((p) => p.source !== 'seed-estimate').primaryKeys()) as string[]);
      await db.prices.bulkPut(catalog.prices.filter((p) => !ownPrices.has(p.id)));
      await db.meta.update('meta', { catalogVersion: catalog.version });
    }
    if (needLibrary) {
      const ids = library.recipes.map((r) => r.id);
      const userOwned = new Set((await db.recipes.bulkGet(ids)).filter((r) => r && (r.source !== 'starter' || r.deletedAt)).map((r) => r!.id));
      const fresh = library.recipes.filter((r) => !userOwned.has(r.id));
      const freshIds = new Set(fresh.map((r) => r.id));
      await db.recipeIngredients.where('recipeId').anyOf([...freshIds]).delete();
      await db.recipes.bulkPut(fresh);
      await db.recipeIngredients.bulkPut(library.recipeIngredients.filter((l) => freshIds.has(l.recipeId)));
      // Before library 4 a smoothie was a snack tagged 'smoothie': the user's own copies become smoothie recipes too.
      if (meta.starterLibraryVersion < 4) {
        await db.recipes.filter((r) => r.tags.includes('smoothie')).modify((r) => {
          r.mealTypes = ['smoothie'];
          r.tags = r.tags.filter((t) => t !== 'smoothie');
        });
      }
      await db.meta.update('meta', { starterLibraryVersion: library.version });
    }
  });
  return { catalog: needCatalog, library: needLibrary };
}
