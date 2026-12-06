// What the week's meals need, what the pantry already covers, what's left to buy and what it costs,
// and what cooking a meal takes out of the pantry.
import { cheapestBuy, findFood, friendly, keepsDays, toBase, type Food, type Pack } from './foods';
import { ALWAYS_HAVE, formatAmount, normalizeName, parseLine } from './ingredients';
import { toISO } from './dates';
import type { PantryItem, PriceRow } from './types';

/** One ingredient line of a recipe (a whole batch), ready for adding up. */
export interface Part {
  key: string;            // the food's id, or the normalized name when it isn't a built-in food
  name: string;
  food?: Food;
  base?: number;          // amount in the food's base unit
  loose?: { qty?: number; unit: string }; // an amount that can't be converted (or no built-in food); qty undefined = "some"
}

export const keyOf = (name: string) => findFood(name)?.id ?? normalizeName(name);

export function recipeParts(ingredients: string[]): Part[] {
  const parts: Part[] = [];
  for (const raw of ingredients) {
    const l = parseLine(raw);
    const n = normalizeName(l.name);
    if (!n || l.optional || ALWAYS_HAVE.has(n)) continue;
    const food = findFood(l.name);
    const base = food && l.qty !== undefined ? toBase(l.qty, l.unit, food) : undefined;
    parts.push({ key: food?.id ?? n, name: l.name.toLowerCase(), food, base, loose: base === undefined ? { qty: l.qty, unit: l.unit ?? '' } : undefined });
  }
  return parts;
}

/** A week's worth of one ingredient. */
export interface Need {
  key: string; name: string; food?: Food;
  base: number;
  loose: Map<string, number>;
  some: boolean;          // a line with no amount ("salt to taste")
  recipes: Set<string>;
}

export function addPart(need: Need | undefined, part: Part, scale: number, title?: string): Need {
  const n: Need = need
    ? { ...need, loose: new Map(need.loose), recipes: new Set(need.recipes) }
    : { key: part.key, name: part.name, food: part.food, base: 0, loose: new Map(), some: false, recipes: new Set() };
  if (part.base !== undefined) n.base += part.base * scale;
  else if (part.loose?.qty !== undefined) n.loose.set(part.loose.unit, (n.loose.get(part.loose.unit) ?? 0) + part.loose.qty * scale);
  else n.some = true;
  if (title) n.recipes.add(title);
  return n;
}

// ---------- The pantry ----------
export interface Stock {
  base: number;
  loose: Map<string, number>;
  plenty: boolean;        // no amount given, or a staple: counted as enough
  expires?: string;       // the soonest use-by date
  names: string[];
  /** Not a built-in food ("chicken"): matched loosely by name. */
  generic: boolean;
}

export function stockOf(pantry: PantryItem[]): Map<string, Stock> {
  const out = new Map<string, Stock>();
  for (const item of pantry) {
    const food = findFood(item.name);
    const key = food?.id ?? normalizeName(item.name);
    if (!key) continue;
    const s: Stock = out.get(key) ?? { base: 0, loose: new Map(), plenty: false, names: [], generic: !food };
    out.set(key, s);
    s.names.push(item.name);
    if (item.expires && (!s.expires || item.expires < s.expires)) s.expires = item.expires;
    const b = food && item.qty !== undefined ? toBase(item.qty, item.unit, food) : undefined;
    if (item.qty === undefined || food?.staple || (food && b === undefined)) s.plenty = true;
    else if (b !== undefined) s.base += b;
    else s.loose.set(item.unit ?? '', (s.loose.get(item.unit ?? '') ?? 0) + item.qty);
  }
  return out;
}

/**
 * The pantry's stock of an ingredient. Pantry names that aren't built-in foods match loosely, so "chicken" covers
 * "chicken thighs".
 */
export function findStock(need: Pick<Need, 'key' | 'name'>, stock: Map<string, Stock>): Stock | undefined {
  const s = stock.get(need.key);
  if (s) return s;
  const a = ` ${normalizeName(need.name)} `;
  for (const [k, v] of stock) if (v.generic && (a.includes(` ${k} `) || ` ${k} `.includes(a))) return v;
  return undefined;
}

/** What's left to buy once the pantry is used. */
export function remaining(need: Need, stock: Stock | undefined): { base: number; loose: Map<string, number>; some: boolean } {
  if (!stock) return { base: need.base, loose: need.loose, some: need.some };
  if (stock.plenty) return { base: 0, loose: new Map(), some: false };
  const loose = new Map<string, number>();
  for (const [unit, qty] of need.loose) {
    const have = stock.loose.get(unit);
    if (have !== undefined) { if (qty > have) loose.set(unit, qty - have); }
    else if (!stock.base && !stock.loose.size) loose.set(unit, qty);
  }
  return { base: Math.max(0, need.base - stock.base), loose, some: false };
}

// ---------- Prices ----------
export interface Prices { pack(food: Food, pack: Pack): number; item(key: string): number | undefined; }
export const packKey = (food: Food, pack: Pack) => `${food.id}:${pack.qty}`;
export const itemKey = (key: string) => `item:${key}`;

export function makePrices(rows: PriceRow[]): Prices {
  const m = new Map(rows.map((r) => [r.key, r.cents]));
  return { pack: (food, pack) => m.get(packKey(food, pack)) ?? pack.cents, item: (key) => m.get(itemKey(key)) };
}

/** What buying what's left costs: whole packs of a built-in food, or the price you gave for anything else. */
export function costOf(need: Pick<Need, 'key' | 'food'>, left: ReturnType<typeof remaining>, prices: Prices) {
  const anything = left.base > 1e-6 || left.loose.size > 0 || left.some;
  if (!anything) return { cents: 0 };
  if (need.food) {
    const smallest = Math.min(...need.food.packs.map((p) => p.qty));
    const buy = cheapestBuy(need.food, left.base > 1e-6 ? left.base : smallest, prices.pack);
    return { cents: buy?.cents, buy };
  }
  return { cents: prices.item(need.key) };
}

// ---------- The shopping list ----------
export interface ShopLine {
  key: string;
  name: string;
  amount: string;         // what the meals still need: "1 ½ lb"
  buy?: string;           // "2 × 1 lb pack"
  cents?: number;         // undefined: no price known
  food?: Food;
  packs?: Pack[];         // the packs whose price can be changed
  recipes: string[];
  /** What goes into the pantry once bought. */
  stocked: { qty?: number; unit?: string };
}

export function shoppingList(uses: { title: string; ingredients: string[]; scale: number }[], pantry: PantryItem[], prices: Prices): ShopLine[] {
  const needs = new Map<string, Need>();
  for (const { title, ingredients, scale } of uses) {
    for (const part of recipeParts(ingredients)) needs.set(part.key, addPart(needs.get(part.key), part, scale, title));
  }
  const stock = stockOf(pantry);
  const lines: ShopLine[] = [];
  for (const need of needs.values()) {
    const left = remaining(need, findStock(need, stock));
    const { cents, buy } = costOf(need, left, prices);
    if (cents === 0) continue;
    const amounts = [...left.loose].map(([unit, qty]) => formatAmount(qty, unit));
    if (need.food && left.base > 1e-6) { const f = friendly(left.base, need.food.base); amounts.unshift(formatAmount(f.qty, f.unit ?? '')); }
    const onlyLoose = !need.food && left.loose.size === 1 ? [...left.loose][0]! : undefined;
    lines.push({
      key: need.key,
      name: need.food?.name ?? need.name,
      amount: amounts.join(' + '),
      buy: buy ? `${buy.count} × ${buy.pack.label}` : undefined,
      cents,
      food: need.food,
      packs: need.food?.packs,
      recipes: [...need.recipes],
      stocked: buy ? friendly(buy.count * buy.pack.qty, need.food!.base)
        : onlyLoose ? { qty: Math.ceil(onlyLoose[1] * 4) / 4, unit: onlyLoose[0] || undefined } : {}
    });
  }
  return lines.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- Use-by dates ----------
export function estimateExpiry(name: string, from = new Date()): string | undefined {
  const food = findFood(name);
  const days = food && keepsDays(food);
  if (!days) return undefined;
  return toISO(new Date(from.getFullYear(), from.getMonth(), from.getDate() + days));
}

// ---------- Cooking ----------
/**
 * What cooking a recipe takes out of the pantry: the soonest-expiring items first. Items with no amount (and
 * staples) are left alone; an item used up is removed.
 */
export function cook(parts: Part[], scale: number, pantry: PantryItem[]): { update: PantryItem[]; remove: string[] } {
  const items = new Map(pantry.map((p) => [p.id, { ...p }]));
  const byExpiry = [...items.values()].sort((a, b) => (a.expires ?? '9999').localeCompare(b.expires ?? '9999'));
  const touched = new Set<string>();
  for (const part of parts) {
    const matches = byExpiry.filter((i) => {
      if (i.qty === undefined || i.qty <= 0) return false;
      const food = findFood(i.name);
      if (food) return food.id === part.food?.id && !food.staple;
      const k = normalizeName(i.name), n = normalizeName(part.name);
      return ` ${n} `.includes(` ${k} `) || ` ${k} `.includes(` ${n} `);
    });
    if (part.food && part.base !== undefined) {
      let left = part.base * scale;
      for (const i of matches) {
        if (left <= 1e-6) break;
        const perUnit = toBase(1, i.unit, part.food);
        if (!perUnit) continue;
        const take = Math.min(left, i.qty! * perUnit);
        i.qty! -= take / perUnit;
        left -= take;
        touched.add(i.id);
      }
    } else if (part.loose?.qty !== undefined) {
      let left = part.loose.qty * scale;
      for (const i of matches) {
        if (left <= 1e-6 || (i.unit ?? '') !== part.loose.unit) continue;
        const take = Math.min(left, i.qty!);
        i.qty! -= take;
        left -= take;
        touched.add(i.id);
      }
    }
  }
  const update: PantryItem[] = [], remove: string[] = [];
  for (const id of touched) {
    const i = items.get(id)!;
    if (i.qty! <= 1e-3) remove.push(id);
    else update.push({ ...i, qty: Math.round(i.qty! * 100) / 100 });
  }
  return { update, remove };
}

/** "1 ½ lb" for a pantry item, or "" when no amount was given. */
export function pantryAmount(item: Pick<PantryItem, 'qty' | 'unit'>): string {
  if (item.qty === undefined) return '';
  const q = Math.round(item.qty * 100) / 100;
  const int = Math.floor(q), frac = q - int;
  const f = Math.abs(frac - 0.25) < 0.01 ? '¼' : Math.abs(frac - 0.5) < 0.01 ? '½' : Math.abs(frac - 0.75) < 0.01 ? '¾' : '';
  const num = f ? (int ? `${int} ${f}` : f) : String(q);
  return item.unit ? `${num} ${item.unit}` : num;
}
