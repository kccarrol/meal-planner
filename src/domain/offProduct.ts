// Reading an Open Food Facts product record (INV-3): its name and brand, its package size, the allergens it
// declares and the ones it "may contain", and which catalog ingredient it most likely is. Pure: no network.
import type { Allergen, Ingredient } from '../data/schema';
import { matchIngredient, normalizeName, type IngredientIndex } from './match';
import { normalizeUnit, toBase } from './units';

export interface Amount { qty: number; unit: string }

/** The fields asked of Open Food Facts; nothing else is fetched. */
export const OFF_FIELDS = [
  'code', 'product_name', 'brands', 'quantity', 'product_quantity', 'product_quantity_unit',
  'allergens_tags', 'traces_tags', 'categories_tags'
] as const;

export interface OffRecord {
  code?: string; product_name?: string; brands?: string; quantity?: string;
  product_quantity?: number | string; product_quantity_unit?: string;
  allergens_tags?: string[]; traces_tags?: string[]; categories_tags?: string[];
}

export interface ScannedProduct {
  name: string;
  brand?: string;
  /** As printed: "15 oz", "1 gallon", "12 pcs". */
  quantityText?: string;
  /** The size as printed, when it can be read: { qty: 15, unit: 'oz' }, { qty: 12, unit: 'count' }. */
  size?: Amount;
  /** Open Food Facts' own metric size (grams or millilitres), a fallback for the printed one. */
  metric?: Amount;
  allergens: Allergen[];
  traces: Allergen[];
  categories: string[];
}

// Open Food Facts allergen tags → the app's allergens. "Gluten" on a US label is nearly always wheat.
const ALLERGEN_TAG: Record<string, Allergen> = {
  'en:peanuts': 'peanut', 'en:nuts': 'treeNut', 'en:milk': 'milk', 'en:eggs': 'egg', 'en:gluten': 'wheat',
  'en:soybeans': 'soy', 'en:fish': 'fish', 'en:crustaceans': 'shellfish', 'en:molluscs': 'shellfish', 'en:sesame-seeds': 'sesame'
};

function allergensOf(tags: string[] | undefined): Allergen[] {
  const out = new Set<Allergen>();
  for (const t of tags ?? []) { const a = ALLERGEN_TAG[t.toLowerCase()]; if (a) out.add(a); }
  return [...out];
}

const firstBrand = (b: string | undefined) => b?.split(',')[0]?.trim() || undefined;
const words = (s: string) => s.replace(/\s+/g, ' ').trim();

// Counted packs: "12 pcs", "36 eggs (36 oz)", "12 ct", or just "12".
const COUNT_RE = /^\s*(\d+)\s*(?:pcs?|pieces?|ct|count|eggs?|each|ea)?\s*(?:\(|$)/i;
const AMOUNT_RE = /(\d+(?:[.,]\d+)?)\s*(fl\.?\s*oz|[a-z]+)/gi;

/** The package size from the printed quantity: the first amount with a unit we know ("20 oz (567 g)" → 20 oz). */
export function readSize(text: string | undefined): Amount | undefined {
  if (!text) return undefined;
  const counted = COUNT_RE.exec(text);
  if (counted) return { qty: Number(counted[1]), unit: 'count' };
  for (const m of text.matchAll(AMOUNT_RE)) {
    const unit = normalizeUnit(m[2]!.replace(/\s+/g, ' '));
    if (unit && unit !== 'count') return { qty: Number(m[1]!.replace(',', '.')), unit };
  }
  return undefined;
}

/** What a scan tells us, from an Open Food Facts record. Undefined when the record has no name to show. */
export function readOffRecord(r: OffRecord): ScannedProduct | undefined {
  const name = words(r.product_name ?? '');
  if (!name) return undefined;
  const brand = firstBrand(r.brands);
  const quantityText = words(r.quantity ?? '') || undefined;
  const metric = Number(r.product_quantity);
  const metricUnit = normalizeUnit(r.product_quantity_unit ?? '');
  const size = readSize(quantityText);
  const metricSize = metric > 0 && metricUnit ? { qty: metric, unit: metricUnit } : undefined;
  const allergens = allergensOf(r.allergens_tags);
  return {
    name, ...(brand ? { brand } : {}), ...(quantityText ? { quantityText } : {}), ...(size ? { size } : {}),
    ...(metricSize ? { metric: metricSize } : {}), allergens, traces: allergensOf(r.traces_tags).filter((a) => !allergens.includes(a)),
    categories: (r.categories_tags ?? []).filter((t) => t.startsWith('en:')).map((t) => t.slice(3).replace(/-/g, ' '))
  };
}

/**
 * The catalog ingredient a product most likely is, for the person to confirm. In order: the product's name exactly;
 * for frozen food, its frozen categories ("frozen mixed vegetables", not the peppers in a pepper blend); a catalog
 * name inside the product's name ("Chunk Light Tuna in Water"); then its categories, most specific first.
 */
export function guessIngredient(p: ScannedProduct, index: IngredientIndex): Ingredient | undefined {
  const exact = (s: string) => index.exact.get(normalizeName(s));
  const specificFirst = [...p.categories].reverse();
  const frozen = p.categories.includes('frozen foods') ? specificFirst.filter((c) => c.startsWith('frozen ')) : [];
  return exact(p.name)
    ?? frozen.map(exact).find(Boolean)
    ?? matchIngredient(p.name, index)
    ?? specificFirst.map(exact).find(Boolean);
}

/** One amount in the ingredient's base unit; a count only converts for counted ingredients. */
function amountToBase(a: Amount, ing: Pick<Ingredient, 'baseUnit' | 'unitMap'>): number | undefined {
  const q = toBase(a.qty, a.unit === 'count' ? undefined : a.unit, ing);
  return q !== undefined && q > 0 ? q : undefined;
}

/** The package size in the ingredient's base unit: the printed size, else the metric one; undefined if neither fits. */
export function packageQtyBase(p: Pick<ScannedProduct, 'size' | 'metric'>, ing: Pick<Ingredient, 'baseUnit' | 'unitMap'>): number | undefined {
  return (p.size && amountToBase(p.size, ing)) ?? (p.metric && amountToBase(p.metric, ing));
}

/**
 * The package as the add sheet shows it: as printed when the sheet offers that unit ("1 gallon", "15 oz", "12"),
 * else in the ingredient's base unit.
 */
export function packageAmount(p: Pick<ScannedProduct, 'size' | 'metric'>, ing: Pick<Ingredient, 'baseUnit' | 'unitMap'>, units: string[]): Amount | undefined {
  if (p.size && units.includes(p.size.unit) && amountToBase(p.size, ing) !== undefined) return p.size;
  const base = packageQtyBase(p, ing);
  return base === undefined ? undefined : { qty: Math.round(base * 10) / 10, unit: ing.baseUnit };
}
