// Match a parsed ingredient name to the catalog and convert to base units (REC-3).
// An unmatched line makes the recipe allergen-UNVERIFIED (schema: ingredientId = null).
import type { Ingredient, RecipeIngredient } from '../data/schema';
import { parseIngredientLine, plannedQty, type ParsedLine } from './parse';
import { singular, toBase } from './units';

// Preparation and size words that don't change what you buy.
const DESCRIPTORS = new Set([
  'fresh', 'freshly', 'chopped', 'diced', 'minced', 'sliced', 'grated', 'shredded', 'crushed', 'ground',
  'large', 'medium', 'small', 'extra', 'ripe', 'boneless', 'skinless', 'cooked', 'uncooked', 'raw',
  'finely', 'roughly', 'coarsely', 'thinly', 'peeled', 'seeded', 'halved', 'quartered', 'cubed',
  'packed', 'heaping', 'level', 'softened', 'melted', 'room', 'temperature', 'cold', 'warm', 'hot',
  'drained', 'rinsed', 'divided', 'about', 'approximately', 'plus', 'more', 'for', 'serving', 'garnish',
  'a', 'an', 'the', 'and', 'or', 'of', 'into', 'pieces', 'inch', 'organic', 'store-bought', 'homemade'
]);
// Note: words like 'ground' stay meaningful in some names ("ground beef"); exact name/alias match is
// tried before descriptors are stripped, so catalog entries named "ground beef" still win.

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(singular)
    .join(' ');
}

function stripDescriptors(norm: string): string {
  return norm.split(' ').filter((w) => !DESCRIPTORS.has(w)).join(' ');
}

export interface IngredientIndex {
  exact: Map<string, Ingredient>;
  keys: { key: string; ing: Ingredient }[]; // longest first, for contained-phrase matching
}

export function buildIndex(ingredients: Ingredient[]): IngredientIndex {
  const exact = new Map<string, Ingredient>();
  const keys: { key: string; ing: Ingredient }[] = [];
  for (const ing of ingredients) {
    for (const n of [ing.name, ...ing.aliases]) {
      const k = normalizeName(n);
      if (!k) continue;
      if (!exact.has(k)) exact.set(k, ing);
      keys.push({ key: k, ing });
    }
  }
  keys.sort((a, b) => b.key.length - a.key.length);
  return { exact, keys };
}

/** Best catalog match, or undefined. Exact name/alias first, then the longest name contained as whole words. */
export function matchIngredient(name: string, index: IngredientIndex): Ingredient | undefined {
  const norm = normalizeName(name);
  if (!norm) return undefined;
  const direct = index.exact.get(norm) ?? index.exact.get(stripDescriptors(norm));
  if (direct) return direct;
  const padded = ` ${norm} `;
  const stripped = ` ${stripDescriptors(norm)} `;
  for (const { key, ing } of index.keys) {
    if (padded.includes(` ${key} `) || stripped.includes(` ${key} `)) return ing;
  }
  return undefined;
}

export type ResolveIssue = 'unmatched' | 'unit' | 'noQty';

export interface ResolvedLine {
  parsed: ParsedLine;
  ingredient?: Ingredient;
  qtyBase: number;
  issue?: ResolveIssue; // shown on the import review screen
}

/**
 * Parse + match + convert. `picked` is an ingredient the person chose for this line on the review screen. Status-tracked items (spices, oil) and "to taste" lines need no amount.
 * "2 (15 oz) cans beans" uses the ingredient's "can" size if it has one, else 2 × 15 oz.
 */
export function resolveLine(raw: string, index: IngredientIndex, picked?: Ingredient): ResolvedLine {
  const parsed = parseIngredientLine(raw);
  const ingredient = picked ?? matchIngredient(parsed.name, index);
  if (!ingredient) return { parsed, qtyBase: 0, issue: 'unmatched' };
  const qty = plannedQty(parsed);
  if (qty === undefined) {
    const fine = parsed.toTaste || ingredient.trackMode === 'status';
    return fine ? { parsed, ingredient, qtyBase: 0 } : { parsed, ingredient, qtyBase: 0, issue: 'noQty' };
  }
  let base = toBase(qty, parsed.unit, ingredient);
  if (base === undefined && parsed.size) {
    const each = toBase(parsed.size.qty, parsed.size.unit, ingredient);
    if (each !== undefined) base = qty * each;
  }
  if (base === undefined) return { parsed, ingredient, qtyBase: 0, issue: 'unit' };
  return { parsed, ingredient, qtyBase: base };
}

/** Build the stored RecipeIngredient row for a line. */
export function toRecipeIngredient(raw: string, index: IngredientIndex, recipeId: string, id: string, picked?: Ingredient): RecipeIngredient {
  const r = resolveLine(raw, index, picked);
  const row: RecipeIngredient = {
    id, recipeId,
    ingredientId: r.issue === 'unmatched' ? null : r.ingredient!.id,
    rawText: raw,
    qtyBase: r.qtyBase,
    optional: r.parsed.optional
  };
  if (r.parsed.note) row.note = r.parsed.note;
  if (r.parsed.swap) row.swap = r.parsed.swap;
  return row;
}
