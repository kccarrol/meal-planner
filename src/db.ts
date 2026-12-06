// Everything is stored on the device (IndexedDB).
import Dexie, { type EntityTable } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { STARTER_RECIPES } from './starter';
import { FOODS, friendly } from './foods';
import { DEFAULT_SETTINGS, MEALS, type Meal, type PantryItem, type Plan, type PriceRow, type Recipe, type Settings, type ShopExtra } from './types';

export class MealsDB extends Dexie {
  recipes!: EntityTable<Recipe, 'id'>;
  pantry!: EntityTable<PantryItem, 'id'>;
  plan!: EntityTable<Plan, 'id'>;
  extras!: EntityTable<ShopExtra, 'id'>;
  /** Shopping-list lines ticked off, by key. */
  checked!: EntityTable<{ key: string }, 'key'>;
  settings!: EntityTable<{ key: 'settings'; value: Settings }, 'key'>;
  /** Prices you corrected (the rest are built-in estimates). */
  prices!: EntityTable<PriceRow, 'key'>;

  constructor(name = 'meals') {
    super(name);
    this.version(1).stores({ recipes: 'id, title', pantry: 'id, name', plan: 'id', extras: 'id', checked: 'key', settings: 'key', prices: 'key' });
  }
}

export const db = new MealsDB();
export const newId = () => crypto.randomUUID();

/** First run: the starter recipes, or what an earlier version of the app had stored on this device. */
export async function init(database: MealsDB = db, oldName = 'meal-planner'): Promise<void> {
  if (await database.settings.get('settings')) return;
  const old = await readOldVersion(oldName).catch((e) => { console.error('Could not read the earlier version\'s data', e); return null; });
  await database.transaction('rw', [database.recipes, database.pantry, database.settings, database.prices], async () => {
    await database.recipes.bulkPut(old?.recipes.length ? old.recipes : STARTER_RECIPES);
    if (old?.pantry.length) await database.pantry.bulkPut(old.pantry);
    if (old?.prices.length) await database.prices.bulkPut(old.prices);
    await database.settings.put({ key: 'settings', value: old?.settings ?? DEFAULT_SETTINGS });
  });
}

/**
 * The earlier, larger version of the app kept its data in another database. Its recipes, favorites, pantry (with
 * amounts and use-by dates), the prices you entered and household size come along.
 */
async function readOldVersion(name: string): Promise<{ recipes: Recipe[]; pantry: PantryItem[]; prices: PriceRow[]; settings: Settings } | null> {
  if (!(await Dexie.exists(name))) return null;
  const old = new Dexie(name);
  await old.open();
  try {
    const has = (t: string) => old.tables.some((x) => x.name === t);
    if (!has('recipes') || !has('recipeIngredients')) return null;
    const lines: any[] = await old.table('recipeIngredients').toArray();
    const favs = new Set(has('ratings') ? (await old.table('ratings').toArray()).filter((r: any) => r.rating === 'fav').map((r: any) => r.recipeId) : []);
    const order = (l: any) => Number(String(l.id).split('-').pop());
    const recipes: Recipe[] = (await old.table('recipes').toArray())
      .filter((r: any) => !r.deletedAt)
      .map((r: any) => ({
        id: r.id,
        title: r.title,
        meals: [...new Set<Meal>((r.mealTypes ?? []).map((m: string) => (m === 'smoothie' ? 'snack' : m)).filter((m: any) => MEALS.includes(m)))],
        servings: r.servings || 4,
        minutes: r.totalMin || undefined,
        ingredients: lines.filter((l) => l.recipeId === r.id).sort((a, b) => order(a) - order(b)).map((l) => l.rawText),
        steps: r.steps ?? [],
        favorite: favs.has(r.id) || undefined
      }));
    const names = new Map<string, string>(has('ingredients') ? (await old.table('ingredients').toArray()).map((i: any) => [i.id, i.name]) : []);
    const pantry: PantryItem[] = [];
    if (has('inventoryLots')) {
      for (const lot of await old.table('inventoryLots').toArray()) {
        const n = names.get(lot.ingredientId);
        if (!n || lot.leftoverOfMealId || lot.status === 'out' || (!lot.status && !(lot.qtyBase > 0))) continue;
        const food = FOODS.find((f) => f.id === lot.ingredientId);
        const amount = !lot.status && food ? friendly(lot.qtyBase, food.base) : {};
        pantry.push({ id: newId(), name: n, ...amount, ...(lot.expiresAt && !lot.status ? { expires: lot.expiresAt } : {}) });
      }
    }
    // Prices the household entered (not the built-in estimates), for pack sizes this version still knows.
    const prices: PriceRow[] = [];
    if (has('prices')) {
      const latest = new Map<string, any>();
      for (const p of await old.table('prices').toArray()) {
        if (p.source === 'seed-estimate') continue;
        const food = FOODS.find((f) => f.id === p.ingredientId);
        if (!food?.packs.some((k) => k.qty === p.packageQtyBase)) continue;
        const key = `${food.id}:${p.packageQtyBase}`;
        if (!latest.has(key) || latest.get(key).observedAt < p.observedAt) latest.set(key, p);
      }
      for (const [key, p] of latest) prices.push({ key, cents: p.priceCents });
    }
    const s: any = has('settings') ? (await old.table('settings').get('settings'))?.value : undefined;
    const people = s ? (s.adults?.length ?? 0) + (s.kids ?? []).filter((k: any) => k.includeInPlans).length : 0;
    return {
      recipes,
      pantry,
      prices,
      settings: { ...DEFAULT_SETTINGS, people: people || DEFAULT_SETTINGS.people }
    };
  } finally {
    old.close();
  }
}

// ---------- Hooks for screens ----------
export const useSettings = () => useLiveQuery(async () => (await db.settings.get('settings'))?.value ?? DEFAULT_SETTINGS);
export const useRecipes = () => useLiveQuery(() => db.recipes.orderBy('title').toArray());
export const usePantry = () => useLiveQuery(() => db.pantry.orderBy('name').toArray());
export const usePrices = () => useLiveQuery(() => db.prices.toArray());
export const usePlan = () => useLiveQuery(async () => (await db.plan.get('current')) ?? null);

export const saveSettings = (value: Settings) => db.settings.put({ key: 'settings', value });

// ---------- Backup ----------
export async function exportBackup(): Promise<string> {
  const [recipes, pantry, plan, extras, prices, settings] = await Promise.all([
    db.recipes.toArray(), db.pantry.toArray(), db.plan.toArray(), db.extras.toArray(), db.prices.toArray(), db.settings.get('settings')
  ]);
  return JSON.stringify({ app: 'meal-planner', version: 2, recipes, pantry, plan, extras, prices, settings: settings?.value }, null, 1);
}

export async function importBackup(json: string): Promise<void> {
  const data = JSON.parse(json);
  if (data?.app !== 'meal-planner' || data.version !== 2 || !Array.isArray(data.recipes)) throw new Error('This file is not a Meal Planner backup.');
  await db.transaction('rw', [db.recipes, db.pantry, db.plan, db.extras, db.checked, db.prices, db.settings], async () => {
    await Promise.all([db.recipes.clear(), db.pantry.clear(), db.plan.clear(), db.extras.clear(), db.checked.clear(), db.prices.clear()]);
    await db.prices.bulkPut(data.prices ?? []);
    await db.recipes.bulkPut(data.recipes);
    await db.pantry.bulkPut(data.pantry ?? []);
    await db.plan.bulkPut(data.plan ?? []);
    await db.extras.bulkPut(data.extras ?? []);
    await db.settings.put({ key: 'settings', value: { ...DEFAULT_SETTINGS, ...data.settings } });
  });
}
