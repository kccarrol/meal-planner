// Recipe import (REC-3, M7). Two ways in, one result: a RecipeDraft for the review screen.
//  - From a website: the schema.org Recipe that most recipe sites publish as JSON-LD. Browsers can't read other sites,
//    so the person's own small helper fetches the page and returns only its JSON-LD blocks (helper/recipe-helper.js).
//  - Pasted text: works offline. Headings ("Ingredients", "Directions") are used when present; otherwise lines that
//    start with an amount are ingredients and longer sentences are steps.
// Everything here is pure and never throws on odd input: what can't be read is left for the person to fill in.
import type { MealType } from '../data/schema';
import type { Cuisine, RecipeDraft } from '../data/recipes';

export class ImportError extends Error {}

const DEFAULTS = {
  servings: 4, activeMin: 20, totalMin: 30, leftoverShelfLifeDays: 4
};

// ---------------------------------------------------------------- text clean-up

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', deg: '°',
  frac12: '½', frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔', frac18: '⅛', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  eacute: 'é', egrave: 'è', ntilde: 'ñ', times: '×', reg: '®', trade: '™', copy: '©'
};

/** Decode HTML entities (twice: some sites encode "&amp;frac12;"). */
export function decodeEntities(s: string): string {
  const once = (t: string) => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
  return once(once(s));
}

/** Plain text from a JSON-LD string field: entities decoded, tags removed, spaces tidied. */
export function cleanText(s: unknown): string {
  if (typeof s !== 'string') return '';
  return decodeEntities(s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[   ]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

// ---------------------------------------------------------------- times and servings

/** ISO 8601 duration ("PT1H30M", "P0DT0H20M") to minutes. */
export function isoMinutes(s: unknown): number | undefined {
  if (typeof s !== 'string') return undefined;
  const m = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(s.trim());
  if (!m || !s.trim().replace(/^P(T)?/i, '')) return textMinutes(s);
  const [d, h, min, sec] = [m[1], m[2], m[3], m[4]].map((x) => (x ? Number(x) : 0)) as [number, number, number, number];
  const total = Math.round(d * 1440 + h * 60 + min + sec / 60);
  return total > 0 ? total : undefined;
}

/** "1 hr 15 mins", "45 minutes", "1 hour", "20 min" to minutes. */
export function textMinutes(s: string): number | undefined {
  let total = 0, found = false;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(h(?:ou)?rs?|hr?s?\b|h\b|m(?:in(?:ute)?s?)?\b)/gi)) {
    found = true;
    total += Number(m[1]) * (/^h/i.test(m[2]!) ? 60 : 1);
  }
  if (!found) {
    const bare = /^\s*(\d+)\s*$/.exec(s);
    if (bare) return Number(bare[1]) || undefined;
  }
  return found && total > 0 ? Math.round(total) : undefined;
}

/** recipeYield is a number, "4 servings", "Makes 12 muffins" or a list of those: the first sensible number. */
export function yieldServings(y: unknown): number | undefined {
  const list = Array.isArray(y) ? y : [y];
  for (const v of list) {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(/(\d+)/.exec(v)?.[1]) : NaN;
    if (Number.isFinite(n) && n >= 1) return Math.min(24, Math.round(n));
  }
  return undefined;
}

// ---------------------------------------------------------------- guessing meal type, cuisine, heat

const MEAL_WORDS: [MealType, RegExp][] = [
  ['breakfast', /\b(breakfast|brunch|pancakes?|waffles?|oatmeal|porridge|granola|muffins?|french toast|frittata|scrambled)\b/i],
  ['lunch', /\b(lunch|sandwich(es)?|wraps?|soups?|salads?)\b/i],
  ['dinner', /\b(dinner|supper|main( course| dish)?|entr[eé]e|casserole|curry|stir[- ]?fry|tacos?|pasta|chili)\b/i],
  ['snack', /\b(snacks?|appetizers?|dips?|bites|bars?|energy balls?|cookies?|desserts?)\b/i]
];

export function guessMealTypes(...texts: string[]): MealType[] {
  const text = texts.join(' · ');
  const found = MEAL_WORDS.filter(([, re]) => re.test(text)).map(([m]) => m);
  return found.length ? found : ['dinner'];
}

export function guessCuisine(text: string): Cuisine {
  if (/\b(mexican|tex[- ]?mex|latin|salvadoran|tacos?|enchiladas?|quesadillas?|burritos?|fajitas?)\b/i.test(text)) return 'mexican';
  if (/\b(asian|chinese|japanese|thai|korean|vietnamese|filipino|indonesian|teriyaki|stir[- ]?fry|fried rice|ramen|sushi)\b/i.test(text)) return 'asian';
  if (/\b(italian|mediterranean|greek|spanish|middle eastern|lebanese|pasta|risotto|pizza)\b/i.test(text)) return 'italian-med';
  if (/\b(american|southern|cajun|bbq|barbecue|comfort)\b/i.test(text)) return 'american';
  return 'other';
}

const HOT = /\b(jalape[nñ]os?|serranos?|habaneros?|cayenne|chipotles?|sriracha|hot sauce|red pepper flakes|chili flakes|gochujang|chili crisp)\b/i;
export const looksSpicy = (lines: string[], keywords = '') => HOT.test(lines.join('\n')) || /\bspicy\b/i.test(keywords);

// ---------------------------------------------------------------- JSON-LD

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const isRecipe = (o: Obj) => {
  const t = o['@type'];
  return t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'));
};

/** The JSON-LD blocks of an HTML page, parsed. Blocks that aren't valid JSON are skipped. */
export function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  for (const m of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    const body = m[1]!.trim().replace(/^<!\[CDATA\[|\]\]>$/g, '');
    try { out.push(JSON.parse(body)); } catch {
      // raw line breaks inside strings are a common fault
      try { out.push(JSON.parse(body.replace(/[\u0000-\u001f]+/g, ' '))); } catch { /* not JSON */ }
    }
  }
  return out;
}

/** The first schema.org Recipe anywhere in some JSON-LD (top level, arrays, @graph, mainEntity, …). */
export function findRecipe(node: unknown, depth = 0): Obj | undefined {
  if (depth > 8) return undefined;
  if (Array.isArray(node)) {
    for (const n of node) { const r = findRecipe(n, depth + 1); if (r) return r; }
    return undefined;
  }
  if (!isObj(node)) return undefined;
  if (isRecipe(node)) return node;
  for (const v of Object.values(node)) {
    if (v && typeof v === 'object') { const r = findRecipe(v, depth + 1); if (r) return r; }
  }
  return undefined;
}

const textList = (v: Json | undefined): string[] =>
  v === undefined || v === null ? [] : Array.isArray(v) ? v.flatMap(textList) : typeof v === 'string' ? [cleanText(v)] : isObj(v) ? textList(v.name ?? v.text) : [];

/** Steps from recipeInstructions: one string, a list of strings, HowToStep objects or HowToSections of them. */
export function instructionSteps(v: Json | undefined): string[] {
  if (v === undefined || v === null) return [];
  if (typeof v === 'string') return cleanText(v).split(/\n+/).map(stripStepNumber).filter(Boolean);
  if (Array.isArray(v)) return v.flatMap(instructionSteps);
  if (isObj(v)) {
    if (v.itemListElement !== undefined) return instructionSteps(v.itemListElement);
    return instructionSteps(v.text ?? v.name ?? null);
  }
  return [];
}

const stripStepNumber = (s: string) => s.replace(/^\s*(?:step\s*)?\d+\s*[.):-]\s*/i, '').trim();
const ingredientLine = (s: string) => s.replace(/^[▢☐□•*\-–]\s*/, '').replace(/\s+/g, ' ').trim();

/** A schema.org Recipe as a draft for the review screen. */
export function draftFromJsonLd(recipe: Obj, sourceUrl?: string): RecipeDraft {
  const title = cleanText(recipe.name) || 'Imported recipe';
  const lines = textList(recipe.recipeIngredient ?? recipe.ingredients).map(ingredientLine).filter(Boolean);
  const steps = instructionSteps(recipe.recipeInstructions);
  const prep = isoMinutes(recipe.prepTime);
  const cook = isoMinutes(recipe.cookTime);
  const total = isoMinutes(recipe.totalTime) ?? (prep !== undefined || cook !== undefined ? (prep ?? 0) + (cook ?? 0) : undefined);
  const activeMin = prep ?? (total !== undefined ? Math.min(total, DEFAULTS.activeMin) : DEFAULTS.activeMin);
  const category = [...textList(recipe.recipeCategory), ...textList(recipe.keywords)].join(', ');
  const cuisineText = textList(recipe.recipeCuisine).join(', ');
  return {
    title,
    mealTypes: guessMealTypes(category, title),
    servings: yieldServings(recipe.recipeYield) ?? DEFAULTS.servings,
    activeMin,
    totalMin: Math.max(activeMin, total ?? DEFAULTS.totalMin),
    cuisine: cuisineText ? guessCuisine(cuisineText) : guessCuisine(`${title} ${category}`),
    packable: false,
    freezable: false,
    spicy: looksSpicy(lines, category),
    leftoverShelfLifeDays: DEFAULTS.leftoverShelfLifeDays,
    toddlerPrepNote: '',
    lines,
    steps,
    source: 'import',
    ...(sourceUrl ? { sourceUrl } : {})
  };
}

/** A recipe from a page's HTML (used in tests; the helper does the extraction on the network side). */
export function draftFromHtml(html: string, sourceUrl?: string): RecipeDraft | undefined {
  const r = findRecipe(jsonLdBlocks(html));
  return r ? draftFromJsonLd(r, sourceUrl) : undefined;
}

// ---------------------------------------------------------------- pasted text

const H_INGREDIENTS = /^(?:ingredients?|what you(?:'|’)?ll need|you(?:'|’)?ll need|shopping list)\s*:?$/i;
const H_STEPS = /^(?:instructions?|directions?|method|steps|preparation|how to make(?: it)?)\s*:?$/i;
const H_STOP = /^(?:notes?|tips?|nutrition(?: facts| information)?|storage|equipment|video)\s*:?$/i;
const META = /^(serves|servings?|yield|makes|prep(?:aration)?(?: time)?|cook(?:ing)?(?: time)?|total(?: time)?|active(?: time)?|hands[- ]on(?: time)?)\s*:?\s*(.+)$/i;
const STARTS_WITH_AMOUNT = /^(?:[-•*▢]\s*)?(?:\d|[½⅓⅔¼¾⅛⅜⅝⅞]|a (?:pinch|dash|handful)|one\b|two\b|three\b|pinch\b|salt\b|pepper\b)/i;

/** Read a recipe someone pasted (from a site, a message, a note). */
export function parsePastedRecipe(text: string): RecipeDraft {
  const raw = cleanText(text).split('\n').map((l) => l.trim()).filter((l) => l && !/^[-=_*]{3,}$/.test(l));
  let title = '';
  let servings: number | undefined, prep: number | undefined, cook: number | undefined, total: number | undefined, active: number | undefined;
  const lines: string[] = [], steps: string[] = [], other: string[] = [];
  let section: 'none' | 'ingredients' | 'steps' | 'stop' = 'none';
  const headed = raw.some((l) => H_INGREDIENTS.test(l)) && raw.some((l) => H_STEPS.test(l));

  for (const l of raw) {
    if (H_INGREDIENTS.test(l)) { section = 'ingredients'; continue; }
    if (H_STEPS.test(l)) { section = 'steps'; continue; }
    if (H_STOP.test(l)) { section = 'stop'; continue; }
    const meta = META.exec(l);
    if (meta && l.length < 60 && section !== 'steps') {
      const [, key, value] = meta as unknown as [string, string, string];
      const k = key.toLowerCase();
      if (/^(serves|serving|yield|makes)/.test(k)) servings = yieldServings(value) ?? servings;
      else if (/^prep/.test(k)) prep = textMinutes(value) ?? prep;
      else if (/^cook/.test(k)) cook = textMinutes(value) ?? cook;
      else if (/^total/.test(k)) total = textMinutes(value) ?? total;
      else active = textMinutes(value) ?? active;
      continue;
    }
    if (section === 'stop') continue;
    if (!title && section === 'none') { title = l.replace(/^#+\s*/, ''); continue; }
    if (headed) {
      if (section === 'ingredients') { if (!/:$/.test(l) || /\d/.test(l)) lines.push(ingredientLine(l)); }   // "For the sauce:" is a subheading
      else if (section === 'steps') { const s = stripStepNumber(l); if (s && !/^step \d+$/i.test(l)) steps.push(s); }
      continue;
    }
    // No headings: amounts make ingredients; sentences make steps
    if (section !== 'steps' && STARTS_WITH_AMOUNT.test(l) && l.length <= 90 && !/^\d+\s*[.)]\s+\w+\s+\w+\s+\w+\s+\w+/.test(l)) lines.push(ingredientLine(l));
    else if (/^\s*(?:step\s*)?\d+\s*[.):]/i.test(l) || (lines.length && l.length > 30)) { steps.push(stripStepNumber(l)); if (section === 'ingredients') section = 'steps'; }
    else other.push(l);
  }

  const activeMin = active ?? prep ?? DEFAULTS.activeMin;
  const totalMin = total ?? (prep !== undefined || cook !== undefined ? (prep ?? 0) + (cook ?? 0) : undefined);
  const name = title || 'Pasted recipe';
  return {
    title: name,
    mealTypes: guessMealTypes(name),
    servings: servings ?? DEFAULTS.servings,
    activeMin,
    totalMin: Math.max(activeMin, totalMin ?? DEFAULTS.totalMin),
    cuisine: guessCuisine(name),
    packable: false,
    freezable: false,
    spicy: looksSpicy(lines),
    leftoverShelfLifeDays: DEFAULTS.leftoverShelfLifeDays,
    toddlerPrepNote: '',
    lines,
    steps,
    source: 'import'
  };
}

// ---------------------------------------------------------------- the helper

/** Check what someone typed as a recipe address. */
export function normalizeUrl(input: string): string | undefined {
  const t = input.trim();
  if (!t) return undefined;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch { return undefined; }
}

/**
 * Ask the person's helper for a page's JSON-LD and turn its Recipe into a draft.
 * The helper answers GET ?url=… with { jsonld: [...] } (or { error }).
 */
export async function importFromUrl(helperUrl: string, pageUrl: string, fetchFn: typeof fetch = fetch): Promise<RecipeDraft> {
  const page = normalizeUrl(pageUrl);
  if (!page) throw new ImportError('That doesn’t look like a web address.');
  const helper = normalizeUrl(helperUrl);
  if (!helper) throw new ImportError('The import helper address in Settings isn’t a web address.');
  const ask = new URL(helper);
  ask.searchParams.set('url', page);
  let res: Response;
  try { res = await fetchFn(ask.toString(), { method: 'GET', signal: AbortSignal.timeout?.(20_000) }); }
  catch (e) {
    console.warn('import helper unreachable', e);
    throw new ImportError('Couldn’t reach the import helper. Check you’re online, or paste the recipe’s text instead.');
  }
  let body: unknown;
  try { body = await res.json(); } catch { throw new ImportError('The import helper sent back something unexpected. Check its address in Settings.'); }
  if (!res.ok || (isObj(body) && typeof body.error === 'string')) {
    const why = isObj(body) && typeof body.error === 'string' ? body.error : `error ${res.status}`;
    throw new ImportError(`The helper couldn’t read that page (${why}). Paste the recipe’s text instead.`);
  }
  const recipe = findRecipe(isObj(body) ? body.jsonld : body);
  if (!recipe) throw new ImportError('No recipe found on that page. Some sites don’t publish one; paste the recipe’s text instead.');
  return draftFromJsonLd(recipe, page);
}
