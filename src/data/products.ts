// Scanned products (INV-3, M8): a barcode is looked up in the products this household has confirmed, then on
// Open Food Facts. What the person confirms is remembered, so the next scan of that product is instant and offline.
// Only the barcode is sent to Open Food Facts: nothing about the household.
import type { Allergen, Ingredient, Product, Settings } from './schema';
import type { MealPlannerDB } from './db';
import { buildIndex } from '../domain/match';
import { guessIngredient, OFF_FIELDS, packageAmount, readOffRecord, type Amount, type OffRecord } from '../domain/offProduct';
import { ALLERGEN_LABEL } from './setup';

export const OFF_PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product/';

/** What a scan found, ready for the add sheet. */
export interface Scan {
  barcode: string;
  /** saved: confirmed here before. online: from Open Food Facts. unknown: nobody knows it. offline: couldn't ask. */
  source: 'saved' | 'online' | 'unknown' | 'offline';
  name?: string;
  brand?: string;
  quantityText?: string;
  size?: Amount;
  metric?: Amount;
  allergens: Allergen[];
  traces: Allergen[];
  /** The ingredient it most likely is (saved: the one confirmed). */
  ingredient?: Ingredient;
  /** Saved products only: one package in the ingredient's base unit. */
  packageQtyBase?: number;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Ask Open Food Facts about one barcode. 'unknown' when it has no usable record; 'offline' when it can't be asked. */
export async function fetchOffRecord(barcode: string, fetchFn: Fetch = fetch, timeoutMs = 8000): Promise<OffRecord | 'unknown' | 'offline'> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${OFF_PRODUCT_URL}${encodeURIComponent(barcode)}.json?fields=${OFF_FIELDS.join(',')}`,
      { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (res.status === 404) return 'unknown';
    if (!res.ok) return 'offline';
    const body = await res.json() as { status?: number; product?: OffRecord };
    return body.status === 1 && body.product ? body.product : 'unknown';
  } catch {
    return 'offline';
  } finally {
    clearTimeout(t);
  }
}

/**
 * Look a barcode up: saved products first, then Open Food Facts. `alsoTry` is another form of the same code
 * (a UPC-E as scanned), since Open Food Facts files some small packs under that.
 */
export async function lookupBarcode(
  db: MealPlannerDB, barcode: string, ingredients: Ingredient[], o: { fetch?: Fetch; alsoTry?: string } = {}
): Promise<Scan> {
  const saved = await db.products.get(barcode);
  if (saved) {
    return {
      barcode, source: 'saved', ...pick(saved, ['name', 'brand', 'size']),
      allergens: saved.allergens ?? [], traces: saved.allergenTraces, packageQtyBase: saved.packageQtyBase,
      ...withIngredient(ingredients.find((i) => i.id === saved.ingredientId))
    };
  }
  let found = await fetchOffRecord(barcode, o.fetch);
  if (found === 'unknown' && o.alsoTry && o.alsoTry !== barcode) found = await fetchOffRecord(o.alsoTry, o.fetch);
  if (found === 'offline') return { barcode, source: 'offline', allergens: [], traces: [] };
  const p = found === 'unknown' ? undefined : readOffRecord(found);
  if (!p) return { barcode, source: 'unknown', allergens: [], traces: [] };
  return {
    barcode, source: 'online', name: p.name, ...pick(p, ['brand', 'quantityText', 'size', 'metric']),
    allergens: p.allergens, traces: p.traces, ...withIngredient(guessIngredient(p, buildIndex(ingredients)))
  };
}

/** Remember a product as the person confirmed it, so the next scan is known at once. */
export async function rememberProduct(db: MealPlannerDB, scan: Scan, ingredient: Ingredient, size: Amount | undefined, packageQtyBase: number): Promise<void> {
  const p: Product = {
    barcode: scan.barcode, ingredientId: ingredient.id, packageQtyBase, allergenTraces: scan.traces,
    ...(scan.allergens.length ? { allergens: scan.allergens } : {}), ...pick(scan, ['name', 'brand']), ...(size ? { size } : {})
  };
  await db.products.put(p);
}

/**
 * One package of a scanned product as the add sheet should show it, for the chosen ingredient: the label's size in
 * a unit the sheet offers, else the size saved for this product (when it's still the same ingredient).
 */
export function scanAmount(scan: Scan, ing: Ingredient, units: string[]): Amount | undefined {
  const a = packageAmount(scan, ing, units);
  if (a) return a;
  return scan.packageQtyBase && scan.ingredient?.id === ing.id ? { qty: scan.packageQtyBase, unit: ing.baseUnit } : undefined;
}

export interface ScanWarning { tone: 'orange' | 'info'; title: string; text: string }

const list = (as: Allergen[]) => as.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(', ');
const hasDaycare = (s: Settings) => Object.values(s.lunchSchedule).some((day) => day?.some((g) => g.mode === 'daycare'));
const NUTS: Allergen[] = ['peanut', 'treeNut'];

/**
 * What the label says that matters here, most serious first: a household allergy it contains or may contain;
 * nuts, when there's a daycare lunch to keep nut-free; and anything it contains that the food list doesn't expect.
 */
export function scanWarnings(scan: Pick<Scan, 'allergens' | 'traces'>, ingredient: Ingredient | undefined, s: Settings | undefined): ScanWarning[] {
  const out: ScanWarning[] = [];
  const allergies = s?.allergies ?? [];
  const contains = scan.allergens.filter((a) => allergies.includes(a));
  const mayContain = scan.traces.filter((a) => allergies.includes(a));
  if (contains.length) out.push({ tone: 'orange', title: `Contains ${list(contains)}`, text: 'Someone here is allergic. Check the label before you use it.' });
  if (mayContain.length) out.push({ tone: 'orange', title: `May contain ${list(mayContain)}`, text: 'Someone here is allergic. The label warns it may have traces.' });
  const nuts = [...scan.allergens, ...scan.traces].filter((a) => NUTS.includes(a) && !allergies.includes(a));
  const nutWarning = !!s && hasDaycare(s) && nuts.length > 0 && !ingredient?.allergens.some((a) => NUTS.includes(a));
  if (nutWarning) {
    out.push({ tone: 'orange', title: `${scan.allergens.some((a) => nuts.includes(a)) ? 'Contains' : 'May contain'} ${list([...new Set(nuts)])}`, text: 'Keep this one out of daycare lunches.' });
  }
  const unexpected = scan.allergens.filter((a) => ingredient && !ingredient.allergens.includes(a) && !allergies.includes(a) && !(nutWarning && NUTS.includes(a)));
  if (unexpected.length && ingredient) out.push({ tone: 'info', title: `Also contains ${list(unexpected)}`, text: `Most ${ingredient.name} doesn’t, so recipes won’t show it. Check the label.` });
  return out;
}

function withIngredient(i: Ingredient | undefined): { ingredient?: Ingredient } {
  return i ? { ingredient: i } : {};
}

/** The listed fields that are set. */
function pick<T extends object, K extends keyof T>(o: T, keys: K[]): Partial<Pick<T, K>> {
  const out: Partial<Pick<T, K>> = {};
  for (const k of keys) if (o[k] !== undefined && o[k] !== '') out[k] = o[k];
  return out;
}
