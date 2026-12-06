// Built-in food facts: how each food is sold (packages and estimated prices), how long it keeps, and unit
// conversions. Quantities are in the food's base unit: grams, millilitres or a count.
import data from './foods.json';
import { normalizeName } from './ingredients';

export type BaseUnit = 'g' | 'ml' | 'count';
export interface Pack { label: string; qty: number; cents: number; }
export interface Food {
  id: string;
  name: string;
  aliases?: string[];
  base: BaseUnit;
  /** Food-specific units, in base units: { cup: 185, can: 425 }. */
  units?: Record<string, number>;
  packs: Pack[];
  /** Days it keeps, by where it's stored. */
  keeps: { pantry?: number; fridge?: number; freezer?: number };
  /** Spices, oils, sauces: having some counts as having enough. */
  staple?: boolean;
}

export const FOODS = data as Food[];

const BY_PHRASE = new Map<string, Food>();
for (const f of FOODS) {
  for (const n of [f.name, ...(f.aliases ?? [])]) {
    const k = normalizeName(n);
    if (k && !BY_PHRASE.has(k)) BY_PHRASE.set(k, f);
  }
}
const PHRASES = [...BY_PHRASE.keys()].sort((a, b) => b.length - a.length);
const cache = new Map<string, Food | undefined>();

/** The built-in food an ingredient name is about: "boneless chicken breasts" → chicken breast. */
export function findFood(name: string): Food | undefined {
  const n = normalizeName(name);
  if (cache.has(n)) return cache.get(n);
  let food = BY_PHRASE.get(n);
  if (!food) {
    const padded = ` ${n} `;
    const p = PHRASES.find((p) => padded.includes(` ${p} `));
    food = p ? BY_PHRASE.get(p) : undefined;
  }
  cache.set(n, food);
  return food;
}

const STANDARD: Record<string, { dim: BaseUnit; base: number }> = {
  g: { dim: 'g', base: 1 }, kg: { dim: 'g', base: 1000 }, oz: { dim: 'g', base: 28.35 }, lb: { dim: 'g', base: 453.6 },
  ml: { dim: 'ml', base: 1 }, l: { dim: 'ml', base: 1000 }, tsp: { dim: 'ml', base: 4.929 }, tbsp: { dim: 'ml', base: 14.787 },
  'fl oz': { dim: 'ml', base: 29.57 }, cup: { dim: 'ml', base: 236.6 }, pint: { dim: 'ml', base: 473.2 }, quart: { dim: 'ml', base: 946.4 }, gallon: { dim: 'ml', base: 3785.4 }
};

/** `qty unit` in the food's base unit, or undefined when it can't be converted (a "bunch" of something sold by weight). */
export function toBase(qty: number, unit: string | undefined, food: Food): number | undefined {
  if (unit === 'dozen') return toBase(qty * 12, undefined, food);
  if (!unit || unit === 'count') return food.base === 'count' ? qty : food.units?.count !== undefined ? qty * food.units.count : undefined;
  const own = food.units?.[unit];
  if (own !== undefined) return qty * own;
  const std = STANDARD[unit];
  return std && std.dim === food.base ? qty * std.base : undefined;
}

/** The cheapest way to buy at least `qty` (base units): one pack size, bought as many times as needed. */
export function cheapestBuy(food: Food, qty: number, priceOf: (food: Food, pack: Pack) => number = (_, p) => p.cents): { pack: Pack; count: number; cents: number } | undefined {
  let best: { pack: Pack; count: number; cents: number } | undefined;
  for (const pack of food.packs) {
    const count = Math.max(1, Math.ceil(qty / pack.qty - 1e-9));
    const cents = count * priceOf(food, pack);
    if (!best || cents < best.cents || (cents === best.cents && count * pack.qty < best.count * best.pack.qty)) best = { pack, count, cents };
  }
  return best;
}

/**
 * How many days it keeps once bought: the longer of the cupboard and the fridge (a can keeps for years unopened,
 * days once opened), or the freezer for food only sold frozen.
 */
export function keepsDays(food: Food): number | undefined {
  const { pantry, fridge, freezer } = food.keeps;
  return pantry !== undefined || fridge !== undefined ? Math.max(pantry ?? 0, fridge ?? 0) : freezer;
}

/** A base quantity in a unit people use: 680 g → { qty: 1.5, unit: 'lb' }. */
export function friendly(qtyBase: number, base: BaseUnit): { qty: number; unit?: string } {
  const r = (n: number, step: number) => Math.round(n / step) * step;
  if (base === 'g') return qtyBase >= 340 ? { qty: r(qtyBase / 453.6, 0.1), unit: 'lb' } : { qty: r(qtyBase / 28.35, 0.5), unit: 'oz' };
  if (base === 'ml') {
    if (qtyBase >= 2839) return { qty: r(qtyBase / 3785.4, 0.25), unit: 'gallon' };
    if (qtyBase >= 59) return { qty: r(qtyBase / 236.6, 0.25), unit: 'cup' };
    return { qty: r(qtyBase / 14.787, 0.5), unit: 'tbsp' };
  }
  return { qty: r(qtyBase, 0.5) };
}
