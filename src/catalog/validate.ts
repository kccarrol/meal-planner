// Catalog validation (PLAN M2a "done when"): every ingredient has nutrition, allergens, shelf life,
// at least one package size and a price, and the safety fields agree with what the food is.
import type { Allergen } from '../data/schema';
import { normalizeName } from '../domain/match';
import type { Catalog } from './build';
import type { Curated } from './curated';

export const MIN_INGREDIENTS = 290;

/** Words that mean an allergen is (almost always) present. Checked against name, aliases and the USDA description. */
const ALLERGEN_WORDS: [Allergen, RegExp][] = [
  ['milk', /\b(milk|cheeses?|butter|creams?|yogurt|whey|buttermilk)\b/],
  ['egg', /\beggs?\b|mayonnaise/],
  ['wheat', /\b(wheat|flour|breads?|pasta|noodles?|crackers?|couscous|bagels?|muffins?|pretzels?|rolls?|buns?|naan|pita|waffles?)\b/],
  ['soy', /\bsoy|tofu|edamame/],
  ['fish', /\bfish\b|salmon|tuna|tilapia|\bcod\b|anchov|worcestershire/],
  ['shellfish', /shrimp|prawn|crab|lobster|crustacean/],
  ['sesame', /sesame|tahini|hummus/],
  ['peanut', /peanut/],
  ['treeNut', /almond|walnut|cashew|pecan|pistachio|hazelnut|macadamia/]
];

export function expectedAllergens(texts: string[]): Allergen[] {
  const t = texts.join(' | ').toLowerCase();
  return ALLERGEN_WORDS.filter(([, re]) => re.test(t)).map(([a]) => a);
}

export function validateCatalog(cat: Catalog, curated: Curated[]): string[] {
  const errs: string[] = [];
  const cur = new Map(curated.map((c) => [c.id, c]));
  const pkgs = new Map<string, number>(), priced = new Map<string, number>();
  for (const p of cat.packageSizes) pkgs.set(p.ingredientId, (pkgs.get(p.ingredientId) ?? 0) + 1);
  for (const p of cat.prices) priced.set(p.ingredientId, (priced.get(p.ingredientId) ?? 0) + 1);

  if (cat.ingredients.length < MIN_INGREDIENTS) errs.push(`only ${cat.ingredients.length} ingredients (want ≥ ${MIN_INGREDIENTS})`);

  const ids = new Set<string>();
  const names = new Map<string, string>();
  for (const ing of cat.ingredients) {
    const e = (m: string) => errs.push(`${ing.id}: ${m}`);
    if (ids.has(ing.id)) e('duplicate id');
    ids.add(ing.id);
    if (!/^[a-z][A-Za-z0-9]*$/.test(ing.id)) e('id must be camelCase letters and digits');

    // Every name and alias must point at exactly one ingredient, or recipe matching becomes a coin toss.
    for (const n of [ing.name, ...ing.aliases]) {
      const key = normalizeName(n);
      const other = names.get(key);
      if (other && other !== ing.id) e(`name/alias "${n}" also used by ${other}`);
      names.set(key, ing.id);
    }

    // Nutrition: present, finite, not negative, and calories roughly agree with the macros (Atwater 4/4/9).
    const c = cur.get(ing.id);
    const n = ing.nutrition;
    for (const [k, v] of Object.entries(n)) if (!Number.isFinite(v) || v < 0) e(`nutrition.${k} is ${v}`);
    const atwater = 4 * n.proteinG + 4 * Math.max(0, n.carbG - n.fiberG) + 2 * n.fiberG + 9 * n.fatG;
    if (!c?.kcalNote && Math.abs(atwater - n.kcal) > 0.25 * Math.max(n.kcal, atwater) + 5) e(`kcal ${n.kcal} vs macros ${atwater.toFixed(0)}`);
    if (n.addedSugarG > n.carbG + 0.5) e(`added sugar ${n.addedSugarG} g exceeds carbs ${n.carbG} g`);
    if (ing.baseUnit === 'count' && !(ing.gramsPerCount && ing.gramsPerCount > 0)) e('count item without gramsPerCount');

    // Shelf life, packages, prices.
    const shelf = Object.values(ing.shelfLifeDays);
    if (!shelf.length || shelf.some((d) => !(d! > 0))) e('needs a shelf life for at least one storage place');
    if (!pkgs.get(ing.id)) e('no package size');
    if (!priced.get(ing.id)) e('no price');

    // Allergens: anything the words imply must be tagged, unless the curated row says the word misleads.
    const src = cat.sources.find((s) => s.ingredientId === ing.id);
    const implied = expectedAllergens([ing.name, ...ing.aliases, src?.usdaDescription ?? '']);
    for (const a of implied) {
      if (!ing.allergens.includes(a) && !c?.notAllergens?.includes(a)) e(`looks like it contains ${a}; tag it or list it in notAllergens`);
    }

    // Young-child safety: whole nuts and seeds need a hazard; an age limit needs an "avoid" hazard.
    if (ing.avoidUnderAge !== undefined && ing.youngChildHazard !== 'avoid') e('avoidUnderAge set without an "avoid" hazard');
    if (ing.youngChildHazard !== 'none' && !ing.hazardNote) e('hazard without a note');
    const nutty = ing.allergens.includes('peanut') || ing.allergens.includes('treeNut');
    if (nutty && ing.aisle === 'pantry' && ing.baseUnit === 'g' && ing.youngChildHazard === 'none' && !/granola/.test(ing.name)) e('nut item without a young-child hazard');
    if (ing.isJuice && !ing.isProduce) e('juice should count (once a day) as produce');
  }

  for (const p of cat.prices) {
    if (!ids.has(p.ingredientId)) errs.push(`price ${p.id}: unknown ingredient`);
    if (!Number.isInteger(p.priceCents) || p.priceCents <= 0) errs.push(`price ${p.id}: ${p.priceCents} is not a positive whole number of cents`);
    if (!(p.packageQtyBase > 0)) errs.push(`price ${p.id}: package quantity ${p.packageQtyBase}`);
    const ing = cat.ingredients.find((i) => i.id === p.ingredientId);
    if (ing && ing.baseUnit !== 'count') {
      const per100 = (p.priceCents / p.packageQtyBase) * 100;
      if (per100 < 5 || per100 > 20000) errs.push(`price ${p.id}: ${per100.toFixed(0)}¢ per 100 ${ing.baseUnit} looks wrong`);
    }
  }
  return errs;
}
