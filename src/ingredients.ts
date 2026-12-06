// Reading ingredient lines, matching them to the pantry and adding them up for the shopping list.

export interface Line { qty?: number; unit?: string; name: string; optional: boolean; }

const FRACTIONS: Record<string, number> = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 };

const UNITS: Record<string, string> = {
  cup: 'cup', cups: 'cup', c: 'cup',
  tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tbs: 'tbsp',
  tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  g: 'g', gram: 'g', grams: 'g', kg: 'kg',
  ml: 'ml', l: 'l', liter: 'l', liters: 'l', quart: 'quart', quarts: 'quart', pint: 'pint', pints: 'pint',
  can: 'can', cans: 'can', jar: 'jar', jars: 'jar', package: 'package', packages: 'package', pkg: 'package',
  bag: 'bag', bags: 'bag', box: 'box', boxes: 'box', bunch: 'bunch', bunches: 'bunch',
  clove: 'clove', cloves: 'clove', slice: 'slice', slices: 'slice', stalk: 'stalk', stalks: 'stalk',
  head: 'head', heads: 'head', pinch: 'pinch', stick: 'stick', sticks: 'stick', block: 'block', loaf: 'loaf'
};

/** Words that describe an ingredient without changing what you buy. */
const DESCRIPTORS = new Set(['fresh', 'ripe', 'large', 'small', 'medium', 'chopped', 'diced', 'minced', 'sliced', 'grated', 'peeled', 'drained', 'rinsed']);
/** Never on a shopping list. */
const ALWAYS_HAVE = new Set(['water', 'ice', 'ice cube', 'hot water', 'cold water']);

function parseNumber(s: string): number | undefined {
  let m = /^(\d+)\s+(\d+)\/(\d+)$/.exec(s);
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = /^(\d+)\/(\d+)$/.exec(s);
  if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : undefined;
  m = /^(\d*)([½⅓⅔¼¾⅛])$/.exec(s);
  if (m) return Number(m[1] || 0) + FRACTIONS[m[2]!]!;
  return /^\d*\.?\d+$/.test(s) ? Number(s) : undefined;
}

const QTY = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d*[½⅓⅔¼¾⅛]|\d*\.?\d+)(?:\s*(?:-|–|to)\s*(?:\d+\/\d+|\d*\.?\d+))?\s*/;

/** "1 1/2 cups rolled oats, rinsed" → { qty: 1.5, unit: 'cup', name: 'rolled oats' }. Never throws. */
export function parseLine(raw: string): Line {
  let s = raw.replace(/\s+/g, ' ').trim().replace(/^[-•*]\s*/, '');
  const optional = /\boptional\b/i.test(s);
  s = s.replace(/\(\s*optional\s*\)|,?\s*optional\b:?/gi, '').replace(/,?\s*(?:or\s+)?to taste\b/gi, '').trim();
  const out: Line = { name: '', optional };
  const q = QTY.exec(s);
  if (q) {
    out.qty = parseNumber(q[1]!.trim());
    s = s.slice(q[0].length);
    s = s.replace(/^\([^)]*\)\s*/, ''); // "2 (15 oz) cans" → keep "cans"
    const u = /^([a-zA-Z]+)\.?(?=\s|$)\s*/.exec(s);
    if (u && UNITS[u[1]!.toLowerCase()]) { out.unit = UNITS[u[1]!.toLowerCase()]; s = s.slice(u[0].length); }
    s = s.replace(/^of\s+/i, '');
  }
  out.name = s.replace(/\s*\([^)]*\)/g, '').split(',')[0]!.trim();
  return out;
}

function singular(w: string): string {
  if (w.length <= 3 || w.endsWith('ss') || w.endsWith('us')) return w;
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.endsWith('oes')) return w.slice(0, -2);
  if (/(ches|shes|xes)$/.test(w)) return w.slice(0, -2);
  return w.endsWith('s') ? w.slice(0, -1) : w;
}

/** A name for comparing: "2 Ripe Bananas" and "banana" both become "banana". */
export function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
    .filter((w) => w && !DESCRIPTORS.has(w)).map(singular).join(' ');
}

/** The pantry, ready for matching. */
export type PantryIndex = string[];
export const pantryIndex = (names: string[]): PantryIndex => names.map(normalizeName).filter(Boolean);

/** "milk" in the pantry covers "whole milk"; "rolled oats" covers "oats". */
export function inPantry(normalized: string, pantry: PantryIndex): boolean {
  if (ALWAYS_HAVE.has(normalized)) return true;
  const a = ` ${normalized} `;
  return pantry.some((p) => a.includes(` ${p} `) || ` ${p} `.includes(a));
}

/** The things a recipe needs you to have: normalized names of its required lines. */
export function recipeNeeds(ingredients: string[]): string[] {
  const names = new Set<string>();
  for (const raw of ingredients) {
    const l = parseLine(raw);
    const n = normalizeName(l.name);
    if (n && !l.optional) names.add(n);
  }
  return [...names];
}

export interface ShopLine {
  key: string;        // normalized name
  name: string;       // as first written
  amount: string;     // "3 cups + 1 can"
  recipes: string[];  // titles of the recipes that need it
}

/**
 * The shopping list for some cooked recipes: everything not already in the pantry, added up.
 * `uses` pairs each recipe with how many times its servings are scaled (people ÷ servings, times how often it's planned).
 */
export function shoppingList(uses: { title: string; ingredients: string[]; scale: number }[], pantry: PantryIndex): ShopLine[] {
  const byKey = new Map<string, { name: string; amounts: Map<string, number>; recipes: Set<string> }>();
  for (const { title, ingredients, scale } of uses) {
    for (const raw of ingredients) {
      const l = parseLine(raw);
      const key = normalizeName(l.name);
      if (!key || l.optional || inPantry(key, pantry)) continue;
      const e = byKey.get(key) ?? { name: l.name.toLowerCase(), amounts: new Map(), recipes: new Set() };
      byKey.set(key, e);
      e.recipes.add(title);
      if (l.qty !== undefined) e.amounts.set(l.unit ?? '', (e.amounts.get(l.unit ?? '') ?? 0) + l.qty * scale);
    }
  }
  return [...byKey.entries()]
    .map(([key, e]) => ({
      key, name: e.name, recipes: [...e.recipes],
      amount: [...e.amounts.entries()].map(([unit, qty]) => formatAmount(qty, unit)).join(' + ')
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Rounded up to something you can measure or buy: whole items, quarter cups, whole cans. */
export function formatAmount(qty: number, unit: string): string {
  const whole = unit === '' || ['can', 'jar', 'package', 'bag', 'box', 'bunch', 'clove', 'slice', 'stalk', 'head', 'stick', 'block', 'loaf'].includes(unit);
  const q = whole ? Math.ceil(qty - 1e-9) : Math.ceil(qty * 4 - 1e-9) / 4;
  const int = Math.floor(q);
  const frac = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' }[q - int] ?? '';
  const num = int && frac ? `${int} ${frac}` : int ? String(int) : frac || '0';
  if (!unit) return num;
  const plural = q > 1 && !['tbsp', 'tsp', 'oz', 'lb', 'g', 'kg', 'ml', 'l'].includes(unit)
    ? (/(ch|sh|x)$/.test(unit) ? unit + 'es' : unit === 'loaf' ? 'loaves' : unit + 's') : unit;
  return `${num} ${plural}`;
}
