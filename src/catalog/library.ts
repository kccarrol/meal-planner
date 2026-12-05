// Starter library: resolve recipe lines against the catalog, then check the PLAN M2b "done when" list.
import type { Ingredient, MealType, Recipe, RecipeFacts, RecipeIngredient } from '../data/schema';
import { buildIndex, resolveLine } from '../domain/match';
import { recipeFacts } from '../domain/nutrition';
import { STARTER_VERSION, type StarterRecipe } from './starter';

export interface Library { version: number; recipes: Recipe[]; recipeIngredients: RecipeIngredient[]; }

export function buildLibrary(starter: StarterRecipe[], ingredients: Ingredient[]): Library & { problems: string[] } {
  const index = buildIndex(ingredients);
  const problems: string[] = [];
  const recipes: Recipe[] = [];
  const recipeIngredients: RecipeIngredient[] = [];
  for (const { lines, ...r } of starter) {
    recipes.push({ ...r, source: 'starter', starterId: r.id, starterVersion: STARTER_VERSION });
    lines.forEach((raw, i) => {
      const res = resolveLine(raw, index);
      if (res.issue) problems.push(`${r.id}: "${raw}" → ${res.issue}${res.ingredient ? ` (${res.ingredient.id})` : ''}`);
      const line: RecipeIngredient = {
        id: `${r.id}-${i + 1}`, recipeId: r.id,
        ingredientId: res.ingredient && res.issue !== 'unmatched' ? res.ingredient.id : null,
        rawText: raw, qtyBase: Math.round(res.qtyBase * 100) / 100, optional: res.parsed.optional
      };
      if (res.parsed.note) line.note = res.parsed.note;
      if (res.parsed.swap) line.swap = res.parsed.swap;
      recipeIngredients.push(line);
    });
  }
  return { version: STARTER_VERSION, recipes, recipeIngredients, problems };
}

/** Per-serving calorie range a recipe's nominal serving should fall in (adult-sized). */
export const KCAL_RANGE: Record<MealType, [number, number]> = {
  breakfast: [200, 800], lunch: [250, 900], dinner: [350, 1100], snack: [60, 450]
};
const SPICY = new Set(['jalapeno', 'cayenne', 'redPepperFlakes', 'hotSauce', 'sriracha']);

export const TARGETS = {
  total: 63, breakfast: 12, quickBreakfast: 8, lunch: 12, dinner: 26, snack: 13, smoothies: 3,
  daycareLunches: 10, leftoverDinners: 15, weeknightDinners: 20, perCuisine: 8
};

export interface LibraryStats {
  byMeal: Record<MealType, number>; quickBreakfasts: number; daycareLunches: string[];
  leftoverDinners: number; weeknightDinners: number; byCuisine: Record<string, number>;
}

/** The youngest child the starter library is written for (this household's daycare toddler). */
export const TODDLER_AGE = 2;

/** Does the recipe hold a food a child of this age must avoid? (No age limit on the ingredient means under 4.) */
export function avoidsForAge(f: RecipeFacts, byId: Map<string, Ingredient>, age = TODDLER_AGE): boolean {
  return f.hazards.some((h) => h.level === 'avoid' && age < (byId.get(h.ingredientId)?.avoidUnderAge ?? 4));
}

/** A daycare lunch: packable, verified nut-free, nothing a 2-year-old must avoid. */
export function isDaycareLunch(r: Recipe, f: RecipeFacts, byId: Map<string, Ingredient>): boolean {
  return r.mealTypes.includes('lunch') && r.packable && f.nutFree && !avoidsForAge(f, byId);
}

export function libraryFacts(lib: Library, byId: Map<string, Ingredient>): Map<string, RecipeFacts> {
  return new Map(lib.recipes.map((r) => [r.id, recipeFacts(r, lib.recipeIngredients.filter((l) => l.recipeId === r.id), byId)]));
}

export function validateLibrary(lib: Library, ingredients: Ingredient[]): { errors: string[]; stats: LibraryStats } {
  const errors: string[] = [];
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const facts = libraryFacts(lib, byId);
  const primary = (r: Recipe) => r.mealTypes[0]!;

  const ids = new Set<string>(), titles = new Set<string>();
  for (const r of lib.recipes) {
    const e = (m: string) => errors.push(`${r.id}: ${m}`);
    const f = facts.get(r.id)!;
    if (ids.has(r.id)) e('duplicate id');
    if (titles.has(r.title.toLowerCase())) e('duplicate title');
    ids.add(r.id); titles.add(r.title.toLowerCase());
    if (!f.verified) e('has unmatched lines');
    if (r.steps.length < 1) e('no steps');
    if (r.totalMin < r.activeMin) e('total time shorter than active time');
    if (!r.cuisine) e('no cuisine');
    if (!r.tags.some((t) => t.startsWith('protein:'))) e('no protein tag');

    const [lo, hi] = KCAL_RANGE[primary(r)];
    const kcal = f.perServing.kcal;
    if (kcal < lo || kcal > hi) e(`${Math.round(kcal)} kcal per serving is outside ${lo}–${hi} for ${primary(r)}`);
    if (f.perServing.sodiumMg > 1500) e(`${Math.round(f.perServing.sodiumMg)} mg sodium per serving`);
    if (primary(r) === 'dinner' && f.perServing.proteinG < 15) e(`only ${f.perServing.proteinG.toFixed(0)} g protein per dinner serving`);

    // Mild by default: anything hot must be an optional line.
    for (const l of lib.recipeIngredients.filter((x) => x.recipeId === r.id)) {
      if (l.ingredientId && SPICY.has(l.ingredientId) && !l.optional) e(`"${l.rawText}" is spicy; make it optional`);
    }
    // "Or any vegetable/fruit" lines start from an ingredient of that pool, so the default and the swaps are alike.
    for (const l of lib.recipeIngredients.filter((x) => x.recipeId === r.id && x.swap)) {
      if (l.optional) e(`"${l.rawText}" can't be both optional and swappable`);
      else if (!l.ingredientId || byId.get(l.ingredientId)?.swapGroup !== l.swap) e(`"${l.rawText}" isn't in the ${l.swap === 'veg' ? 'vegetable' : 'fruit'} pool`);
    }
    // Packable recipes go in lunchboxes: no ingredient a toddler must avoid.
    if (r.packable && avoidsForAge(f, byId)) e(`packable but contains a food to avoid at age ${TODDLER_AGE}`);
  }

  const count = (p: (r: Recipe) => boolean) => lib.recipes.filter(p).length;
  const stats: LibraryStats = {
    byMeal: {
      breakfast: count((r) => primary(r) === 'breakfast'), lunch: count((r) => primary(r) === 'lunch'),
      dinner: count((r) => primary(r) === 'dinner'), snack: count((r) => primary(r) === 'snack')
    },
    quickBreakfasts: count((r) => r.mealTypes.includes('breakfast') && r.activeMin <= 15),
    daycareLunches: lib.recipes.filter((r) => isDaycareLunch(r, facts.get(r.id)!, byId)).map((r) => r.id),
    leftoverDinners: count((r) => r.mealTypes.includes('dinner') && r.tags.includes('leftovers') && r.leftoverShelfLifeDays >= 3 && r.servings >= 6),
    weeknightDinners: count((r) => r.mealTypes.includes('dinner') && r.activeMin <= 45 && !r.tags.includes('weekend')),
    byCuisine: lib.recipes.reduce<Record<string, number>>((a, r) => ({ ...a, [r.cuisine!]: (a[r.cuisine!] ?? 0) + 1 }), {})
  };
  const t = TARGETS;
  const smoothies = lib.recipes.filter((r) => r.tags.includes('smoothie'));
  if (smoothies.length < t.smoothies) errors.push(`${smoothies.length} smoothies (want ≥ ${t.smoothies})`);
  for (const r of smoothies) {
    const f = facts.get(r.id)!;
    if (!r.mealTypes.includes('snack')) errors.push(`${r.id}: a smoothie must be a snack recipe`);
    if (!f.nutFree || avoidsForAge(f, byId)) errors.push(`${r.id}: smoothies must be nut-free and safe at age ${TODDLER_AGE}`);
  }
  if (lib.recipes.length !== t.total) errors.push(`${lib.recipes.length} recipes (want ${t.total})`);
  for (const m of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
    if (Math.abs(stats.byMeal[m] - t[m]) > 2) errors.push(`${stats.byMeal[m]} ${m} recipes (want about ${t[m]})`);
  }
  if (stats.quickBreakfasts < t.quickBreakfast) errors.push(`${stats.quickBreakfasts} breakfasts at ≤ 15 min (want ≥ ${t.quickBreakfast})`);
  if (stats.daycareLunches.length < t.daycareLunches) errors.push(`${stats.daycareLunches.length} daycare lunches (want ≥ ${t.daycareLunches})`);
  if (stats.leftoverDinners < t.leftoverDinners) errors.push(`${stats.leftoverDinners} leftover-friendly dinners (want ≥ ${t.leftoverDinners})`);
  if (stats.weeknightDinners < t.weeknightDinners) errors.push(`${stats.weeknightDinners} weeknight dinners ≤ 45 min (want ≥ ${t.weeknightDinners})`);
  for (const c of ['american', 'mexican', 'asian', 'italian-med']) {
    if ((stats.byCuisine[c] ?? 0) < t.perCuisine) errors.push(`${stats.byCuisine[c] ?? 0} ${c} recipes (want ≥ ${t.perCuisine})`);
  }
  return { errors, stats };
}
