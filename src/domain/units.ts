// Units and conversion to base units (g | ml | count). Schema: quantities are stored in base units.
import type { BaseUnit, Ingredient } from '../data/schema';

type Dim = 'mass' | 'volume' | 'count';
interface UnitDef { dim: Dim; toBase: number }

// US customary kitchen units.
export const UNITS: Record<string, UnitDef> = {
  g: { dim: 'mass', toBase: 1 },
  kg: { dim: 'mass', toBase: 1000 },
  oz: { dim: 'mass', toBase: 28.349523125 },
  lb: { dim: 'mass', toBase: 453.59237 },
  ml: { dim: 'volume', toBase: 1 },
  l: { dim: 'volume', toBase: 1000 },
  tsp: { dim: 'volume', toBase: 4.92892159375 },
  tbsp: { dim: 'volume', toBase: 14.78676478125 },
  'fl oz': { dim: 'volume', toBase: 29.5735295625 },
  cup: { dim: 'volume', toBase: 236.5882365 },
  pint: { dim: 'volume', toBase: 473.176473 },
  quart: { dim: 'volume', toBase: 946.352946 },
  gallon: { dim: 'volume', toBase: 3785.411784 },
  count: { dim: 'count', toBase: 1 }
};

const ALIASES: Record<string, string> = {
  gram: 'g', grams: 'g', gr: 'g', kilogram: 'kg', kilograms: 'kg', kgs: 'kg',
  ounce: 'oz', ounces: 'oz', pound: 'lb', pounds: 'lb', lbs: 'lb',
  milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml', mls: 'ml',
  liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  teaspoon: 'tsp', teaspoons: 'tsp', tsps: 'tsp',
  tablespoon: 'tbsp', tablespoons: 'tbsp', tbsps: 'tbsp', tbs: 'tbsp', tbl: 'tbsp',
  'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz', floz: 'fl oz', 'fl. oz': 'fl oz',
  cups: 'cup', c: 'cup', pints: 'pint', pt: 'pint', quarts: 'quart', qt: 'quart',
  gallons: 'gallon', gal: 'gallon',
  each: 'count', ea: 'count'
};

/** Canonical unit name, or undefined if not a measuring unit. "t" = tsp and "T" = tbsp (case matters only there). */
export function normalizeUnit(raw: string): string | undefined {
  const s = raw.trim().replace(/\.$/, '');
  if (s === 't') return 'tsp';
  if (s === 'T') return 'tbsp';
  const low = s.toLowerCase();
  if (low in UNITS) return low;
  return ALIASES[low];
}

export function isKnownUnit(raw: string): boolean {
  return normalizeUnit(raw) !== undefined;
}

const BASE_DIM: Record<BaseUnit, Dim> = { g: 'mass', ml: 'volume', count: 'count' };

/**
 * Convert `qty unit` to the ingredient's base unit.
 * Order: the ingredient's own unitMap ("cup" of rice = 185 g, "can" = 425 g, "clove" = 1),
 * then standard conversion when the dimension matches. Returns undefined when it can't convert
 * (e.g. "cup" of a count-tracked ingredient with no unitMap entry): the caller flags the line for review.
 */
export function toBase(
  qty: number,
  unit: string | undefined,
  ing: Pick<Ingredient, 'baseUnit' | 'unitMap'>
): number | undefined {
  if (unit === undefined) {
    return ing.baseUnit === 'count' ? qty : ing.unitMap['count'] !== undefined ? qty * ing.unitMap['count'] : undefined;
  }
  const canon = normalizeUnit(unit) ?? unit.trim().toLowerCase();
  const mapped = ing.unitMap[canon] ?? ing.unitMap[singular(canon)];
  if (mapped !== undefined) return qty * mapped;
  const def = UNITS[canon];
  if (def && def.dim === BASE_DIM[ing.baseUnit]) return qty * def.toBase;
  return undefined;
}

/** Convert a base quantity back to a standard display unit. */
export function fromBase(qtyBase: number, unit: string): number {
  const u = normalizeUnit(unit);
  if (!u) throw new RangeError(`unknown unit: ${unit}`);
  return qtyBase / UNITS[u]!.toBase;
}

/** Simple English singular for matching ("tomatoes" → "tomato", "berries" → "berry"). */
export function singular(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (/(ches|shes|sses|xes|toes|oes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}
