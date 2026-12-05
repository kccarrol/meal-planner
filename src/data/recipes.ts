// Recipes (PLAN M4): list facts and filters, cost per serving, save/edit (a starter recipe becomes
// the user's own copy), restore a starter recipe, delete, and ratings. Facts are always computed, never stored.
import { daysBetween } from '../domain/dates';
import { buildIndex, normalizeName, resolveLine, toRecipeIngredient, type ResolveIssue } from '../domain/match';
import { recipeFacts } from '../domain/nutrition';
import type { Library } from '../catalog/library';
import type { MealPlannerDB } from './db';
import { newId } from './ids';
import type {
  Id, ISODate, Ingredient, InventoryLot, MealType, Nutrition, Price, Rating, Recipe, RecipeFacts, RecipeIngredient
} from './schema';

export const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_LABEL: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
export type Cuisine = NonNullable<Recipe['cuisine']>;
export const CUISINES: Cuisine[] = ['american', 'mexican', 'asian', 'italian-med', 'other'];
export const CUISINE_LABEL: Record<Cuisine, string> = {
  american: 'American', mexican: 'Mexican', asian: 'Asian', 'italian-med': 'Italian & Med', other: 'Other'
};
/** The recipe list's sections: the meal types, with the daily smoothies (snack recipes tagged 'smoothie') on their own. */
export type RecipeCategory = MealType | 'smoothie';
export const RECIPE_CATEGORIES: RecipeCategory[] = ['breakfast', 'lunch', 'dinner', 'snack', 'smoothie'];
export const CATEGORY_LABEL: Record<RecipeCategory, string> = { ...MEAL_LABEL, smoothie: 'Smoothie' };
export const isSmoothie = (r: Pick<Recipe, 'tags'>) => r.tags.includes('smoothie');

/** Every category a recipe belongs to: a smoothie is only a smoothie; anything else, each of its meal types. */
export function recipeCategories(r: Pick<Recipe, 'tags' | 'mealTypes'>): RecipeCategory[] {
  return isSmoothie(r) ? ['smoothie'] : MEAL_TYPES.filter((m) => r.mealTypes.includes(m));
}

/**
 * Cards split into sections, in category order, empty sections left out. A recipe is listed once,
 * under `within` when given (the category being filtered to), else under its first category.
 */
export function groupByCategory(cards: RecipeCard[], within?: RecipeCategory): { category: RecipeCategory; cards: RecipeCard[] }[] {
  const groups = new Map<RecipeCategory, RecipeCard[]>();
  for (const c of cards) {
    const cats = recipeCategories(c.recipe);
    const cat = within && cats.includes(within) ? within : cats[0] ?? 'dinner';
    groups.set(cat, [...(groups.get(cat) ?? []), c]);
  }
  return RECIPE_CATEGORIES.filter((cat) => groups.has(cat)).map((category) => ({ category, cards: groups.get(category)! }));
}

export const RATING_LABEL: Record<Rating['rating'], string> = { fav: 'Favorite', neutral: 'It’s fine', dislike: 'Don’t plan this' };

/** Cheapest cents per base unit for each ingredient. */
export function unitPrices(prices: Price[]): Map<Id, number> {
  const m = new Map<Id, number>();
  for (const p of prices) {
    if (p.packageQtyBase <= 0) continue;
    const u = p.priceCents / p.packageQtyBase;
    m.set(p.ingredientId, Math.min(m.get(p.ingredientId) ?? Infinity, u));
  }
  return m;
}

/**
 * Food cost of one serving at the cheapest known price. Staples tracked as have/low/out (spices, oil, salt)
 * cost nothing per use (PLAN §4), and optional or unmatched lines are left out.
 */
export function servingCostCents(recipe: Pick<Recipe, 'servings'>, lines: RecipeIngredient[], byId: Map<Id, Ingredient>, perUnit: Map<Id, number>): number {
  let total = 0;
  for (const l of lines) {
    const ing = l.ingredientId ? byId.get(l.ingredientId) : undefined;
    if (!ing || l.optional || ing.trackMode === 'status') continue;
    total += (perUnit.get(ing.id) ?? 0) * l.qtyBase;
  }
  return total / Math.max(1, recipe.servings);
}

export interface RecipeCard {
  recipe: Recipe;
  facts: RecipeFacts;
  costCents: number;           // per serving
  rating?: Rating['rating'];
  cookedCount: number;
}

export function recipeCards(
  recipes: Recipe[], lines: RecipeIngredient[], byId: Map<Id, Ingredient>, prices: Price[], ratings: Rating[]
): RecipeCard[] {
  const byRecipe = new Map<Id, RecipeIngredient[]>();
  for (const l of lines) (byRecipe.get(l.recipeId) ?? byRecipe.set(l.recipeId, []).get(l.recipeId)!).push(l);
  const perUnit = unitPrices(prices);
  const rate = new Map(ratings.map((r) => [r.recipeId, r]));
  return recipes
    .map((recipe) => {
      const ls = byRecipe.get(recipe.id) ?? [];
      const r = rate.get(recipe.id);
      return {
        recipe,
        facts: recipeFacts(recipe, ls, byId),
        costCents: servingCostCents(recipe, ls, byId, perUnit),
        ...(r && r.rating !== 'neutral' ? { rating: r.rating } : {}),
        cookedCount: r?.cookedCount ?? 0
      };
    })
    .sort((a, b) => a.recipe.title.localeCompare(b.recipe.title));
}

export interface RecipeFilter {
  q?: string;
  mealType?: MealType;
  category?: RecipeCategory;   // like mealType, but 'snack' leaves out smoothies and 'smoothie' is only them
  cuisine?: Cuisine;
  favorites?: boolean;
  packable?: boolean;
  nutFree?: boolean;
  maxActiveMin?: number;       // 15 or 45
  hideDisliked?: boolean;
}

export function filterRecipes(cards: RecipeCard[], f: RecipeFilter): RecipeCard[] {
  const q = f.q ? normalizeName(f.q) : '';
  return cards.filter(({ recipe: r, facts, rating }) =>
    (!q || normalizeName([r.title, ...r.tags].join(' ')).includes(q))
    && (!f.mealType || r.mealTypes.includes(f.mealType))
    && (!f.category || recipeCategories(r).includes(f.category))
    && (!f.cuisine || r.cuisine === f.cuisine)
    && (!f.favorites || rating === 'fav')
    && (!f.packable || r.packable)
    && (!f.nutFree || facts.nutFree)
    && (f.maxActiveMin === undefined || r.activeMin <= f.maxActiveMin)
    && (!f.hideDisliked || rating !== 'dislike'));
}

/** "10 min" / "1 h 15 min" / "8 h". */
export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export const isSpicy = (r: Pick<Recipe, 'tags'>) => r.tags.includes('spicy');

// ---------- Ingredient lines in the detail view ----------

export type PantryMark = { kind: 'have' } | { kind: 'soon'; days: number } | { kind: 'low' } | null;

/** Is this ingredient in the pantry, and does it need using soon? */
export function pantryMarks(lots: InventoryLot[], today: ISODate, soonDays = 3): Map<Id, PantryMark> {
  const m = new Map<Id, PantryMark>();
  for (const lot of lots) {
    if (lot.status === 'out' || (lot.status === undefined && lot.qtyBase <= 0)) continue;
    const prev = m.get(lot.ingredientId);
    let mark: PantryMark = lot.status === 'low' ? { kind: 'low' } : { kind: 'have' };
    if (lot.expiresAt && lot.status === undefined) {
      const days = daysBetween(today, lot.expiresAt);
      if (days <= soonDays) mark = { kind: 'soon', days };
    }
    // "Use soon" beats "have", which beats "low".
    const rank = (x: PantryMark) => (x?.kind === 'soon' ? 3 : x?.kind === 'have' ? 2 : x?.kind === 'low' ? 1 : 0);
    if (!prev || rank(mark) > rank(prev) || (mark?.kind === 'soon' && prev.kind === 'soon' && mark.days < prev.days)) m.set(lot.ingredientId, mark);
  }
  return m;
}

// ---------- Editing ----------

export interface RecipeDraft {
  title: string;
  mealTypes: MealType[];
  servings: number;
  activeMin: number;
  totalMin: number;
  cuisine: Cuisine;
  packable: boolean;
  freezable: boolean;
  spicy: boolean;
  leftoverShelfLifeDays: number;
  toddlerPrepNote: string;
  lines: string[];             // one ingredient per line, as typed
  steps: string[];
  /** Ingredients picked by hand for lines the food list didn't recognize, by line text. */
  picked?: Record<string, Id>;
  /** Set for an imported recipe. */
  source?: 'import';
  sourceUrl?: string;
}

export function draftFrom(recipe: Recipe, lines: RecipeIngredient[], ingredients?: Ingredient[]): RecipeDraft {
  // a line stored with an ingredient the matcher wouldn't find itself was picked by hand: keep that choice
  const picked: Record<string, Id> = {};
  if (ingredients) {
    const index = buildIndex(ingredients);
    for (const l of lines) if (l.ingredientId && resolveLine(l.rawText, index).ingredient?.id !== l.ingredientId) picked[l.rawText] = l.ingredientId;
  }
  return {
    ...(Object.keys(picked).length ? { picked } : {}),
    title: recipe.title,
    mealTypes: [...recipe.mealTypes],
    servings: recipe.servings,
    activeMin: recipe.activeMin,
    totalMin: recipe.totalMin,
    cuisine: recipe.cuisine ?? 'other',
    packable: recipe.packable,
    freezable: recipe.freezable,
    spicy: isSpicy(recipe),
    leftoverShelfLifeDays: recipe.leftoverShelfLifeDays,
    toddlerPrepNote: recipe.toddlerPrepNote ?? '',
    lines: lines.map((l) => l.rawText),
    steps: [...recipe.steps]
  };
}

export const EMPTY_DRAFT: RecipeDraft = {
  title: '', mealTypes: ['dinner'], servings: 4, activeMin: 20, totalMin: 30, cuisine: 'american',
  packable: false, freezable: false, spicy: false, leftoverShelfLifeDays: 4, toddlerPrepNote: '', lines: [], steps: []
};

/** Split a text box into its non-empty lines. */
export const textLines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export interface LineCheck { raw: string; ingredient?: Ingredient; issue?: ResolveIssue }

/** How each typed line matches the catalog, for the editor's live check. */
export function checkLines(lines: string[], ingredients: Ingredient[], picked: Record<string, Id> = {}): LineCheck[] {
  const index = buildIndex(ingredients);
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  return lines.map((raw) => {
    const r = resolveLine(raw, index, picked[raw] ? byId.get(picked[raw]) : undefined);
    return { raw, ...(r.ingredient ? { ingredient: r.ingredient } : {}), ...(r.issue ? { issue: r.issue } : {}) };
  });
}

/** Problems that stop a save, in plain words. Unmatched lines don't: they only mark the recipe unchecked. */
export function draftErrors(d: RecipeDraft): string[] {
  const e: string[] = [];
  if (!d.title.trim()) e.push('Give the recipe a name.');
  if (d.mealTypes.length === 0) e.push('Pick at least one meal.');
  if (!(d.servings >= 1)) e.push('Serves must be at least 1.');
  if (!(d.activeMin >= 0) || !(d.totalMin >= d.activeMin)) e.push('Total time can’t be shorter than hands-on time.');
  if (d.lines.length === 0) e.push('Add at least one ingredient.');
  return e;
}

/** Build the stored recipe and its lines from a draft (pure; for tests and preview). */
export function recipeFromDraft(d: RecipeDraft, id: Id, ingredients: Ingredient[], base?: Recipe): { recipe: Recipe; lines: RecipeIngredient[] } {
  const tags = (base?.tags ?? []).filter((t) => t !== 'spicy' && t !== 'mild');
  tags.push(d.spicy ? 'spicy' : 'mild');
  const recipe: Recipe = {
    id,
    title: d.title.trim(),
    mealTypes: MEAL_TYPES.filter((m) => d.mealTypes.includes(m)),
    servings: Math.round(d.servings),
    activeMin: Math.round(d.activeMin),
    totalMin: Math.round(d.totalMin),
    steps: d.steps.map((s) => s.trim()).filter(Boolean),
    tags,
    cuisine: d.cuisine,
    packable: d.packable,
    freezable: d.freezable,
    leftoverShelfLifeDays: Math.max(1, Math.round(d.leftoverShelfLifeDays)),
    source: base?.source === 'import' || d.source === 'import' ? 'import' : 'user',
    ...(d.toddlerPrepNote.trim() ? { toddlerPrepNote: d.toddlerPrepNote.trim() } : {}),
    ...(base?.starterId ? { starterId: base.starterId } : {}),
    ...(base?.starterVersion ? { starterVersion: base.starterVersion } : {}),
    ...(base?.sourceUrl || d.sourceUrl ? { sourceUrl: base?.sourceUrl ?? d.sourceUrl } : {})
  };
  const index = buildIndex(ingredients);
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const pick = (raw: string) => (d.picked?.[raw] ? byId.get(d.picked[raw]) : undefined);
  const lines = d.lines.map((raw, i) => toRecipeIngredient(raw, index, id, `${id}-${i + 1}`, pick(raw)));
  return { recipe, lines };
}

/**
 * Save a draft. Editing a starter recipe keeps its id (so ratings and plans still point at it) but makes it
 * the user's own copy, which starter-library updates never overwrite.
 */
export async function saveRecipe(db: MealPlannerDB, d: RecipeDraft, existingId?: Id): Promise<Id> {
  const errors = draftErrors(d);
  if (errors.length) throw new Error(errors.join(' '));
  const ingredients = await db.ingredients.toArray();
  const base = existingId ? await db.recipes.get(existingId) : undefined;
  const id = base?.id ?? newId();
  const { recipe, lines } = recipeFromDraft(d, id, ingredients, base);
  await db.transaction('rw', db.recipes, db.recipeIngredients, async () => {
    await db.recipeIngredients.where('recipeId').equals(id).delete();
    await db.recipes.put(recipe);
    await db.recipeIngredients.bulkPut(lines);
  });
  return id;
}

const loadStarterLibrary = async () => (await import('../catalog/starter-library.json')).default as unknown as Library;

/** Put an edited starter recipe back to the version that shipped with the app. */
export async function restoreStarter(db: MealPlannerDB, id: Id, load: () => Promise<Library> = loadStarterLibrary): Promise<boolean> {
  const lib = await load();
  const original = lib.recipes.find((r) => r.id === id);
  if (!original) return false;
  await db.transaction('rw', db.recipes, db.recipeIngredients, async () => {
    await db.recipeIngredients.where('recipeId').equals(id).delete();
    await db.recipes.put(original);
    await db.recipeIngredients.bulkPut(lib.recipeIngredients.filter((l) => l.recipeId === id));
  });
  return true;
}

/** A recipe's ingredient lines in the order they were written (stored as "<recipeId>-<n>"). */
export async function recipeLines(db: MealPlannerDB, recipeId: Id): Promise<RecipeIngredient[]> {
  const n = (l: RecipeIngredient) => Number(l.id.split('-').pop());
  return (await db.recipeIngredients.where('recipeId').equals(recipeId).toArray()).sort((a, b) => n(a) - n(b));
}

/** A starter recipe (or the user's version of one) is kept, marked deleted, so it can be restored. */
export const isRestorable = (r: Pick<Recipe, 'starterId'>) => !!r.starterId;

/**
 * Delete a recipe. The user's own recipes are removed for good, with their rating. Starter recipes, and the
 * user's versions of them, are marked deleted instead: hidden from the list, never planned, kept out of
 * starter-library updates, and restorable with restoreDeletedRecipe. Their rating is kept for a restore.
 */
export async function deleteRecipe(db: MealPlannerDB, id: Id, today: ISODate): Promise<void> {
  const r = await db.recipes.get(id);
  if (!r) return;
  if (isRestorable(r)) {
    await db.recipes.update(id, { deletedAt: today });
    return;
  }
  await db.transaction('rw', db.recipes, db.recipeIngredients, db.ratings, async () => {
    await db.recipeIngredients.where('recipeId').equals(id).delete();
    await db.ratings.delete(id);
    await db.recipes.delete(id);
  });
}

/** Bring back a deleted starter recipe, as it was when it was deleted. */
export async function restoreDeletedRecipe(db: MealPlannerDB, id: Id): Promise<void> {
  await db.recipes.update(id, { deletedAt: undefined });    // Dexie removes a property set to undefined
}

export const isDeleted = (r: Pick<Recipe, 'deletedAt'>) => !!r.deletedAt;

export async function setRating(db: MealPlannerDB, recipeId: Id, rating: Rating['rating']): Promise<void> {
  await db.transaction('rw', db.ratings, async () => {
    const r = await db.ratings.get(recipeId);
    await db.ratings.put({ recipeId, cookedCount: 0, ...r, rating });
  });
}

export const isEditedStarter = (r: Recipe) => !!r.starterId && r.source !== 'starter';

/** Per-serving numbers in the order they're listed in the detail view. */
export function nutritionRows(n: Nutrition): [string, string][] {
  return [
    ['Protein', `${Math.round(n.proteinG)} g`],
    ['Carbs', `${Math.round(n.carbG)} g`],
    ['Fat', `${Math.round(n.fatG)} g`],
    ['Fiber', `${Math.round(n.fiberG)} g`],
    ['Sodium', `${Math.round(n.sodiumMg)} mg`],
    ['Added sugar', `${Math.round(n.addedSugarG)} g`]
  ];
}
