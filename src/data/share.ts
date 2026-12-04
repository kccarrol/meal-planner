// Sharing with another phone (no sync): a recipe, the week's plan or the shopping list goes out through the phone's
// share sheet as readable text plus a small file. The other phone's Meal Planner opens that file (Settings › Sharing,
// or "Open a shared file") and adds what's in it. Nothing is sent anywhere by the app itself.
import type { MealPlannerDB } from './db';
import { SCHEMA_VERSION } from './db';
import type { Id, Ingredient, ISODate, MealPlan, PlannedMeal, Recipe, RecipeIngredient, Settings, ShoppingItem, Store } from './schema';
import { formatMinutes } from './recipes';
import { storeLists } from './shopping';
import { addDays, dayName, weekdayOf } from '../domain/dates';
import { formatCents } from '../domain/money';
import { loadPlan } from '../planner/plans';
import { fmtDate, mealOrder, slotLabel } from '../screens/mealText';
import { BACKUP_APP } from './backup';

export const SHARE_APP = 'meal-planner';
export const SHARE_KIND = 'share';
export const SHARE_FORMAT = 1;

export interface SharedRecipe { recipe: Recipe; lines: RecipeIngredient[] }
export interface SharedWeek {
  plan: MealPlan; meals: PlannedMeal[]; shopping: ShoppingItem[];
  /** The sender's stores, so items land in the store of the same name on the other phone. */
  stores: Pick<Store, 'id' | 'name'>[];
  /** The sender's people in order, so portions belong to the same adult or child on the other phone. */
  people: { adults: Id[]; kids: Id[] };
}
export type ShareWhat = 'recipes' | 'plan' | 'list';
export interface SharePack {
  app: typeof SHARE_APP; kind: typeof SHARE_KIND; format: number; schemaVersion: number;
  sharedAt: string;                       // ISO timestamp
  what: ShareWhat;
  recipes: SharedRecipe[];
  week?: SharedWeek;
}

export class ShareError extends Error {}

// ---------------------------------------------------------------- packing (the sending phone)

const pack = (what: ShareWhat, recipes: SharedRecipe[], week?: SharedWeek, now = new Date()): SharePack => ({
  app: SHARE_APP, kind: SHARE_KIND, format: SHARE_FORMAT, schemaVersion: SCHEMA_VERSION, sharedAt: now.toISOString(), what, recipes, ...(week ? { week } : {})
});

async function loadRecipes(db: MealPlannerDB, ids: Id[]): Promise<SharedRecipe[]> {
  const recipes = (await db.recipes.bulkGet(ids)).filter((r): r is Recipe => !!r);
  const lines = await db.recipeIngredients.where('recipeId').anyOf(recipes.map((r) => r.id)).toArray();
  return recipes.map((recipe) => {
    const { deletedAt: _, ...rest } = recipe;
    return { recipe: rest, lines: lines.filter((l) => l.recipeId === recipe.id) };
  });
}

/** One or more recipes, with their ingredient lines. */
export async function packRecipes(db: MealPlannerDB, ids: Id[], now?: Date): Promise<SharePack> {
  const recipes = await loadRecipes(db, ids);
  if (!recipes.length) throw new ShareError('That recipe is gone.');
  return pack('recipes', recipes, undefined, now);
}

/** The household's own recipes (not deleted, not the untouched starter ones every phone already has). */
export async function ownRecipeIds(db: MealPlannerDB): Promise<Id[]> {
  return (await db.recipes.filter((r) => r.source !== 'starter' && !r.deletedAt).toArray()).map((r) => r.id);
}

/**
 * A week: plan, meals and shopping list together, plus any recipe the plan uses that the other phone may not have
 * (anything but an untouched starter recipe). `what` says whether the plan or the list was shared.
 */
export async function packWeek(db: MealPlannerDB, planId: Id, what: 'plan' | 'list', now?: Date): Promise<SharePack> {
  const r = await loadPlan(db, planId);
  const [settings, stores] = await Promise.all([db.settings.get('settings'), db.stores.toArray()]);
  const recipeIds = [...new Set(r.meals.map((m) => m.recipeId).filter((x): x is Id => !!x))];
  const used = (await db.recipes.bulkGet(recipeIds)).filter((x): x is Recipe => !!x && x.source !== 'starter').map((x) => x.id);
  const week: SharedWeek = {
    plan: r.plan,
    meals: r.meals.map(({ deducted: _, ...m }) => m),
    shopping: r.shopping.map(({ lotId: _, ...i }) => i),
    stores: stores.map((s) => ({ id: s.id, name: s.name })),
    people: { adults: settings?.value.adults.map((a) => a.id) ?? [], kids: settings?.value.kids.map((k) => k.id) ?? [] }
  };
  return pack(what, await loadRecipes(db, used), week, now);
}

// ---------------------------------------------------------------- readable text (for Messages, Notes, email)

const bullet = (s: string) => `• ${s}`;

export function recipeText(recipe: Recipe, lines: RecipeIngredient[]): string {
  const meta = [`Serves ${recipe.servings}`, `${formatMinutes(recipe.activeMin)} hands-on`, ...(recipe.totalMin > recipe.activeMin ? [`${formatMinutes(recipe.totalMin)} total`] : [])];
  const parts = [
    recipe.title,
    meta.join(' · '),
    '',
    'Ingredients',
    ...lines.map((l) => bullet(l.rawText)),
    ...(recipe.steps.length ? ['', 'Steps', ...recipe.steps.map((s, i) => `${i + 1}. ${s}`)] : []),
    ...(recipe.toddlerPrepNote ? ['', `For little ones: ${recipe.toddlerPrepNote}`] : []),
    ...(recipe.sourceUrl ? ['', `From ${recipe.sourceUrl}`] : [])
  ];
  return parts.join('\n');
}

export function recipesText(recipes: SharedRecipe[]): string {
  return recipes.map((r) => recipeText(r.recipe, r.lines)).join('\n\n— — —\n\n');
}

const weekRange = (start: ISODate) => `${fmtDate(start)} – ${fmtDate(addDays(start, 6))}`;

/** What a planned meal is called: the recipe, its leftovers, or a plain snack like an apple. */
export function mealTitle(m: PlannedMeal, recipes: Map<Id, Pick<Recipe, 'title'>>, ingredients: Map<Id, Pick<Ingredient, 'name'>>): string {
  if (m.kind === 'stapleSnack') {
    const name = m.stapleIngredientId ? ingredients.get(m.stapleIngredientId)?.name : undefined;
    return name ? name[0]!.toUpperCase() + name.slice(1) : 'Snack';
  }
  const title = (m.recipeId ? recipes.get(m.recipeId)?.title : undefined) ?? 'A meal';
  return m.kind === 'leftover' ? `${title} (leftovers)` : title;
}

export function weekText(plan: MealPlan, meals: PlannedMeal[], recipes: Map<Id, Pick<Recipe, 'title'>>, ingredients: Map<Id, Pick<Ingredient, 'name'>>): string {
  const out = [`Meal plan · ${weekRange(plan.startDate)}`];
  const sorted = [...meals].sort((a, b) => a.date.localeCompare(b.date) || mealOrder(a) - mealOrder(b));
  let day = '';
  for (const m of sorted) {
    if (m.date !== day) { day = m.date; out.push('', `${dayName(m.date)}, ${fmtDate(m.date).split(', ')[1]}`); }
    out.push(bullet(`${slotLabel(m)}: ${mealTitle(m, recipes, ingredients)}`));
  }
  return out.join('\n');
}

/** The list by store and aisle, what's left to get first. Items already in the cart are listed at the end. */
export function listText(plan: MealPlan, items: ShoppingItem[], ingredients: Map<Id, Ingredient>, stores: Store[]): string {
  const lists = storeLists(items, ingredients, stores.length ? stores : [{ id: 'store', name: 'Store', sortOrder: 0 }]);
  const total = lists.reduce((t, l) => t + l.totalCents, 0);
  const out = [`Shopping list · ${weekRange(plan.startDate)}`, `About ${formatCents(total)}`];
  const got: string[] = [];
  for (const l of lists) {
    const open = l.aisles.map((a) => ({ ...a, rows: a.rows.filter((r) => r.item.state === 'open') })).filter((a) => a.rows.length);
    got.push(...l.aisles.flatMap((a) => a.rows.filter((r) => r.item.state === 'bought').map((r) => r.name)));
    if (!open.length) continue;
    if (lists.length > 1) out.push('', l.store.name.toUpperCase());
    for (const a of open) {
      out.push('', a.label);
      for (const r of a.rows) out.push(`☐ ${r.name}${r.amount ? ` — ${r.amount}` : ''}`);
    }
  }
  if (got.length) out.push('', `Already got: ${got.join(', ')}`);
  return out.join('\n');
}

/** The text that goes with a pack, and a file name for it. */
export async function shareMessage(db: MealPlannerDB, p: SharePack): Promise<{ title: string; text: string; fileName: string }> {
  const how = 'To add it to Meal Planner: save the attached file, then in the app open Settings › Sharing › Open a shared file.';
  if (p.what === 'recipes') {
    const title = p.recipes.length === 1 ? p.recipes[0]!.recipe.title : `${p.recipes.length} recipes`;
    return { title, text: `${recipesText(p.recipes)}\n\n${how}`, fileName: `meal-planner-${slug(title)}.txt` };
  }
  const w = p.week!;
  const ingredients = new Map((await db.ingredients.toArray()).map((i) => [i.id, i]));
  if (p.what === 'plan') {
    const ids = [...new Set(w.meals.map((m) => m.recipeId).filter((x): x is Id => !!x))];
    const recipes = new Map((await db.recipes.bulkGet(ids)).filter((x): x is Recipe => !!x).map((r) => [r.id, r]));
    return { title: `Meal plan from ${fmtDate(w.plan.startDate)}`, text: `${weekText(w.plan, w.meals, recipes, ingredients)}\n\n${how}`, fileName: `meal-planner-plan-${w.plan.startDate}.txt` };
  }
  const stores = await db.stores.orderBy('sortOrder').toArray();
  return { title: `Shopping list for ${fmtDate(w.plan.startDate)}`, text: `${listText(w.plan, w.shopping, ingredients, stores)}\n\n${how}`, fileName: `meal-planner-list-${w.plan.startDate}.txt` };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'recipe';

// ---------------------------------------------------------------- opening (the receiving phone)

/** Check a shared file before anything is added. Messages are written for the person opening it. */
export function parseShare(text: string): SharePack {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new ShareError('This file isn’t from Meal Planner. Choose the file that came with the shared message.'); }
  const p = data as Partial<SharePack> & { tables?: unknown };
  if (p && typeof p === 'object' && p.app === BACKUP_APP && p.tables) {
    throw new ShareError('This is a full backup, not a shared item. Restore it from Settings › Backup instead.');
  }
  if (!p || typeof p !== 'object' || p.app !== SHARE_APP || p.kind !== SHARE_KIND || !Array.isArray(p.recipes)) {
    throw new ShareError('This file isn’t from Meal Planner. Choose the file that came with the shared message.');
  }
  if ((p.schemaVersion ?? Infinity) > SCHEMA_VERSION || (p.format ?? Infinity) > SHARE_FORMAT) {
    throw new ShareError('This was shared from a newer version of the app. Update the app, then try again.');
  }
  if (p.what !== 'recipes' && p.what !== 'plan' && p.what !== 'list') throw new ShareError('This shared file is damaged.');
  if (p.what !== 'recipes' && !(p.week && p.week.plan && Array.isArray(p.week.meals) && Array.isArray(p.week.shopping))) {
    throw new ShareError('This shared file is damaged.');
  }
  for (const r of p.recipes) if (!r?.recipe?.id || !Array.isArray(r.lines)) throw new ShareError('This shared file is damaged.');
  return p as SharePack;
}

export interface SharePreview {
  what: ShareWhat;
  sharedAt: string;
  /** Recipes that will be added, and ones this phone has that will be replaced by the shared version. */
  newRecipes: string[]; updatedRecipes: string[];
  week?: { startDate: ISODate; meals: number; items: number; replacesPlan: boolean; differentStart: boolean };
}

/** Starter recipes this phone already has (edited or not) are left alone: the other phone has nothing newer to give. */
const keepsOwn = (incoming: Recipe, existing?: Recipe) => !!existing && incoming.source === 'starter';

export async function previewShare(db: MealPlannerDB, p: SharePack): Promise<SharePreview> {
  const existing = await db.recipes.bulkGet(p.recipes.map((r) => r.recipe.id));
  const newRecipes: string[] = [], updatedRecipes: string[] = [];
  p.recipes.forEach((r, i) => {
    const had = existing[i];
    if (!had) newRecipes.push(r.recipe.title);
    else if (!keepsOwn(r.recipe, had)) updatedRecipes.push(r.recipe.title);
  });
  let week: SharePreview['week'];
  if (p.week) {
    const settings = (await db.settings.get('settings'))?.value;
    const start = p.week.plan.startDate;
    week = {
      startDate: start,
      meals: p.week.meals.length,
      items: p.week.shopping.length,
      replacesPlan: (await db.mealPlans.where('startDate').equals(start).count()) > 0,
      differentStart: !!settings && weekdayOf(start) !== settings.shoppingDay
    };
  }
  return { what: p.what, sharedAt: p.sharedAt, newRecipes, updatedRecipes, ...(week ? { week } : {}) };
}

/**
 * Adds what was shared, all or nothing. Recipes are added, or replace this phone's copy of the same recipe.
 * A week replaces this phone's plan for that week (a week has one plan), with its shopping list and check-offs.
 * The pantry isn't touched: each phone keeps its own.
 */
export async function importShare(db: MealPlannerDB, p: SharePack): Promise<void> {
  await db.transaction('rw', [db.recipes, db.recipeIngredients, db.ingredients, db.mealPlans, db.plannedMeals, db.shoppingItems, db.stores, db.settings], async () => {
    const known = new Set((await db.ingredients.toCollection().primaryKeys()) as Id[]);
    for (const { recipe, lines } of p.recipes) {
      const had = await db.recipes.get(recipe.id);
      if (keepsOwn(recipe, had)) continue;
      await db.recipeIngredients.where('recipeId').equals(recipe.id).delete();
      await db.recipes.put(recipe);
      // a food this phone's list doesn't have leaves the line unmatched, which keeps the allergy checks honest
      await db.recipeIngredients.bulkPut(lines.map((l) => ({ ...l, recipeId: recipe.id, ingredientId: l.ingredientId && known.has(l.ingredientId) ? l.ingredientId : null })));
    }
    if (!p.week) return;
    const w = p.week;
    const settings = (await db.settings.get('settings'))?.value;
    if (!settings) throw new ShareError('Finish setup before adding a shared plan.');
    const storeId = await storeMapper(db, w.stores);
    const personId = personMapper(w.people, settings);
    const old = await db.mealPlans.where('startDate').equals(w.plan.startDate).toArray();
    for (const d of [...old, ...((await db.mealPlans.get(w.plan.id)) ? [{ id: w.plan.id }] : [])]) {
      await db.plannedMeals.where('planId').equals(d.id).delete();
      await db.shoppingItems.where('planId').equals(d.id).delete();
      await db.mealPlans.delete(d.id);
    }
    await db.mealPlans.put(w.plan);
    await db.plannedMeals.bulkPut(w.meals.map(({ deducted: _, ...m }) => ({ ...m, planId: w.plan.id, portions: m.portions.map((x) => ({ ...x, personId: personId(x.personId) })) })));
    await db.shoppingItems.bulkPut(w.shopping.map(({ lotId: _, ...i }) => ({
      ...i, planId: w.plan.id, storeId: storeId(i.storeId), ...(i.boughtStoreId ? { boughtStoreId: storeId(i.boughtStoreId) } : {})
    })));
  });
}

/** The sender's store → this phone's store with the same name, else this phone's first store. */
async function storeMapper(db: MealPlannerDB, theirs: SharedWeek['stores']): Promise<(id: Id) => Id> {
  const mine = await db.stores.orderBy('sortOrder').toArray();
  const byName = new Map(mine.map((s) => [s.name.trim().toLowerCase(), s.id]));
  const map = new Map(theirs.map((s) => [s.id, byName.get(s.name.trim().toLowerCase())]));
  const ids = new Set(mine.map((s) => s.id));
  return (id) => map.get(id) ?? (ids.has(id) ? id : mine[0]?.id ?? id);
}

/** The sender's first adult is this phone's first adult, and so on; kids the same. */
function personMapper(theirs: SharedWeek['people'], s: Settings): (id: Id) => Id {
  const map = new Map<Id, Id>();
  theirs.adults.forEach((id, i) => { const mine = s.adults[i]?.id; if (mine) map.set(id, mine); });
  theirs.kids.forEach((id, i) => { const mine = s.kids[i]?.id; if (mine) map.set(id, mine); });
  return (id) => map.get(id) ?? id;
}
