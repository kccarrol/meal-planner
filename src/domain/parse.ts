// Ingredient-line parser (REC-3, REC-8 import). Turns "1 1/2 cups long-grain rice, rinsed" into
// { qty: 1.5, unit: 'cup', name: 'long-grain rice', note: 'rinsed' }. Pure and total: never throws,
// and anything it can't read stays in `name` so the review screen can show it.
import { normalizeUnit } from './units';

export interface ParsedLine {
  raw: string;
  qty?: number;            // undefined = no amount ("salt to taste")
  qtyMax?: number;         // upper end of a range ("1-2 tbsp")
  unit?: string;           // canonical measuring unit ('cup') or container word ('can', 'clove')
  size?: { qty: number; unit: string }; // "2 (15 oz) cans" → { qty: 15, unit: 'oz' }
  name: string;
  note?: string;
  optional: boolean;
  toTaste: boolean;
  /** "…, or any vegetable" / "(or any fruit)": the planner may pick another vegetable or fruit. */
  swap?: 'veg' | 'fruit';
}

const SWAP_RE = /\s*[,(]?\s*\bor (?:any|another|other) (vegetables?|veggies?|veg|fruits?)\b\s*\)?/i;

const VULGAR: Record<string, number> = {
  '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5,
  '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8
};
const VULGAR_CLASS = Object.keys(VULGAR).join('');

// Container / natural units: kept as words and resolved through the ingredient's unitMap.
const CONTAINERS = new Set([
  'can', 'jar', 'package', 'pkg', 'packet', 'bag', 'box', 'bottle', 'carton', 'container', 'tub',
  'bunch', 'clove', 'slice', 'stalk', 'head', 'sprig', 'pinch', 'dash', 'stick', 'handful',
  'piece', 'fillet', 'loaf', 'link', 'ear', 'leaf', 'block', 'scoop', 'envelope'
]);
const CONTAINER_PLURAL: Record<string, string> = {
  cans: 'can', jars: 'jar', packages: 'package', pkgs: 'pkg', packets: 'packet', bags: 'bag', boxes: 'box',
  bottles: 'bottle', cartons: 'carton', containers: 'container', tubs: 'tub', bunches: 'bunch',
  cloves: 'clove', slices: 'slice', stalks: 'stalk', heads: 'head', sprigs: 'sprig', pinches: 'pinch',
  dashes: 'dash', sticks: 'stick', handfuls: 'handful', pieces: 'piece', fillets: 'fillet', loaves: 'loaf',
  links: 'link', ears: 'ear', leaves: 'leaf', blocks: 'block', scoops: 'scoop', envelopes: 'envelope'
};

const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d*\\.\\d+|\\d+[${VULGAR_CLASS}]?|[${VULGAR_CLASS}])`;
const QTY_RE = new RegExp(`^(${NUM})(?:\\s*(?:-|–|to)\\s*(${NUM}))?\\s*`);
const SIZE_RE = new RegExp(`^\\(\\s*(${NUM})\\s*-?\\s*([a-zA-Z. ]+?)\\s*\\)\\s*`);

/** Parse "1 1/2", "1/2", "1½", "½", ".5". */
export function parseNumber(s: string): number | undefined {
  const t = s.trim();
  let m = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = /^(\d+)\/(\d+)$/.exec(t);
  if (m) return Number(m[2]) === 0 ? undefined : Number(m[1]) / Number(m[2]);
  m = new RegExp(`^(\\d+)([${VULGAR_CLASS}])$`).exec(t);
  if (m) return Number(m[1]) + VULGAR[m[2]!]!;
  if (t in VULGAR) return VULGAR[t];
  if (/^\d*\.?\d+$/.test(t)) return Number(t);
  return undefined;
}

function takeUnit(rest: string): { unit?: string; rest: string } {
  const two = /^([a-zA-Z.]+\s+[a-zA-Z.]+)\b\s*/.exec(rest);
  if (two) {
    const u = normalizeUnit(two[1]!);
    if (u === 'fl oz') return { unit: u, rest: rest.slice(two[0].length) };
  }
  const one = /^([a-zA-Z.]+)(?=\s|$|,)\s*/.exec(rest);
  if (!one) return { rest };
  const word = one[1]!;
  const lower = word.toLowerCase().replace(/\.$/, '');
  const measuring = normalizeUnit(word);
  if (measuring) return { unit: measuring, rest: rest.slice(one[0].length) };
  if (CONTAINERS.has(lower)) return { unit: lower, rest: rest.slice(one[0].length) };
  if (lower in CONTAINER_PLURAL) return { unit: CONTAINER_PLURAL[lower], rest: rest.slice(one[0].length) };
  return { rest };
}

export function parseIngredientLine(raw: string): ParsedLine {
  let s = raw.replace(/\s+/g, ' ').trim().replace(/^[-•*]\s*/, '');
  const out: ParsedLine = { raw, name: '', optional: false, toTaste: false };

  if (/\(\s*optional\s*\)|,\s*optional\b|^optional:?\s*/i.test(s)) {
    out.optional = true;
    s = s.replace(/\(\s*optional\s*\)|,\s*optional\b|^optional:?\s*/gi, '').trim();
  }
  const swap = SWAP_RE.exec(s);
  if (swap) {
    out.swap = /^f/i.test(swap[1]!) ? 'fruit' : 'veg';
    s = s.replace(SWAP_RE, ' ').replace(/\s+/g, ' ').trim();
  }
  if (/\bto taste\b/i.test(s)) {
    out.toTaste = true;
    s = s.replace(/,?\s*(?:or\s+)?to taste\b/gi, '').trim();
  }

  const q = QTY_RE.exec(s);
  if (q) {
    const lo = parseNumber(q[1]!);
    const hi = q[2] ? parseNumber(q[2]) : undefined;
    if (lo !== undefined) {
      out.qty = lo;
      if (hi !== undefined && hi > lo) out.qtyMax = hi;
      s = s.slice(q[0].length);
    }
  }

  const size = SIZE_RE.exec(s);
  if (size && out.qty !== undefined) {
    const sq = parseNumber(size[1]!);
    const su = normalizeUnit(size[2]!);
    if (sq !== undefined && su) {
      out.size = { qty: sq, unit: su };
      s = s.slice(size[0].length);
    }
  }

  if (out.qty !== undefined) {
    const u = takeUnit(s);
    if (u.unit) { out.unit = u.unit; s = u.rest; }
    s = s.replace(/^of\s+/i, '');
  }

  // Split "name, note" and trailing parenthetical notes.
  const parenNotes: string[] = [];
  s = s.replace(/\s*\(([^)]*)\)/g, (_, inner: string) => {
    if (inner.trim()) parenNotes.push(inner.trim());
    return '';
  });
  const notes: string[] = [];
  const comma = s.indexOf(',');
  if (comma >= 0) {
    const n = s.slice(comma + 1).trim();
    if (n) notes.push(n);
    s = s.slice(0, comma);
  }
  notes.push(...parenNotes);
  out.name = s.trim();
  if (notes.length) out.note = notes.join('; ');
  return out;
}

/** Quantity used for planning: the midpoint of a range. */
export function plannedQty(p: ParsedLine): number | undefined {
  if (p.qty === undefined) return undefined;
  return p.qtyMax !== undefined ? (p.qty + p.qtyMax) / 2 : p.qty;
}
