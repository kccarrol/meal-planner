// Merge the curated list with the USDA extract into catalog rows (pure; used by the build script and the tests).
import type { Ingredient, Nutrition, PackageSize, Price } from '../data/schema';
import { SWAP_GROUPS, type Curated } from './curated';

export const CATALOG_VERSION = 2; // 2: vegetable and fruit pools for "or any vegetable/fruit" recipe lines
export const SEED_PRICE_DATE = '2026-12-01';

/** One SR Legacy food as the extract stores it: per 100 g, plus household portions. */
export interface UsdaFood {
  fdcId: number;
  per100g: { kcal: number; proteinG: number; carbG: number; fatG: number; fiberG: number; sodiumMg: number; sugarsG: number; addedSugarG?: number };
  portions: { amount: number; modifier: string; grams: number }[];
}
export interface UsdaExtract { source: string; foods: Record<string, UsdaFood>; }

export interface CatalogSource { ingredientId: string; fdcId: number | null; usdaDescription: string | null; note?: string; }
export interface Catalog {
  version: number;
  source: string;
  ingredients: Ingredient[];
  packageSizes: PackageSize[];
  prices: Price[];
  sources: CatalogSource[];
}

const round = (x: number, dp = 2) => Math.round(x * 10 ** dp) / 10 ** dp;

/** Grams per cup / tbsp / tsp from USDA portion rows ("cup, chopped" → cup). The first plain match wins. */
export function volumeWeights(portions: UsdaFood['portions']): Record<string, number> {
  const out: Record<string, number> = {};
  const units: [string, RegExp][] = [['cup', /^cups?\b/], ['tbsp', /^tbsps?\b|^tablespoons?\b/], ['tsp', /^tsps?\b|^teaspoons?\b/]];
  for (const [unit, re] of units) {
    const rows = portions.filter((p) => re.test(p.modifier.toLowerCase()) && p.amount > 0 && p.grams > 0);
    const plain = rows.find((p) => /^\w+$/.test(p.modifier.trim())) ?? rows[0];
    if (plain) out[unit] = round(plain.grams / plain.amount, 1);
  }
  return out;
}

export function buildCatalog(curated: Curated[], extract: UsdaExtract): Catalog & { problems: string[] } {
  const problems: string[] = [];
  const ingredients: Ingredient[] = [], packageSizes: PackageSize[] = [], prices: Price[] = [], sources: CatalogSource[] = [];

  for (const c of curated) {
    const food = c.usda === null ? undefined : extract.foods[c.usda];
    if (c.usda !== null && !food) { problems.push(`${c.id}: USDA food not in extract: "${c.usda}"`); continue; }
    const baseUnit = c.baseUnit ?? 'g';

    // Per 100 g first, then scale to the base unit.
    const u = food?.per100g;
    const sugarsG = u?.sugarsG ?? 0;
    const per100g: Nutrition = {
      kcal: u?.kcal ?? 0, proteinG: u?.proteinG ?? 0, carbG: u?.carbG ?? 0, fatG: u?.fatG ?? 0,
      fiberG: u?.fiberG ?? 0, sodiumMg: u?.sodiumMg ?? 0,
      addedSugarG: c.sugar === 'all' ? sugarsG : typeof c.sugar === 'number' ? c.sugar : u?.addedSugarG ?? 0,
      ...c.nutrition
    };
    const factor = baseUnit === 'g' ? 1 : baseUnit === 'ml' ? (c.density ?? NaN) : (c.gramsPerCount ?? NaN) / 100;
    const nutrition = Object.fromEntries(
      Object.entries(per100g).map(([k, v]) => [k, round(v * factor, k === 'kcal' || k === 'sodiumMg' ? 1 : 3)])
    ) as unknown as Nutrition;

    // Units: USDA cup/tbsp/tsp weights for gram items; weight units for count items; curated entries win.
    const unitMap: Record<string, number> = {};
    if (baseUnit === 'g' && food) Object.assign(unitMap, volumeWeights(food.portions));
    if (baseUnit === 'count' && c.gramsPerCount) {
      unitMap['g'] = round(1 / c.gramsPerCount, 5);
      unitMap['oz'] = round(28.349523125 / c.gramsPerCount, 4);
      unitMap['lb'] = round(453.59237 / c.gramsPerCount, 3);
    }
    Object.assign(unitMap, c.unitMap);

    const shelfLifeDays = Object.fromEntries(Object.entries(c.shelf ?? {}).filter(([, v]) => v !== undefined));
    const ing: Ingredient = {
      id: c.id, name: c.name, aliases: c.aliases ?? [], aisle: c.aisle, baseUnit, unitMap, nutrition,
      nova: c.nova ?? 1, allergens: [...new Set(c.allergens ?? [])].sort(),
      youngChildHazard: c.hazard?.[0] ?? 'none',
      isProduce: c.produce ?? false,
      shelfLifeDays, trackMode: c.status ? 'status' : 'quantity',
      catalogVersion: CATALOG_VERSION, userEdited: false
    };
    if (c.hazard) ing.hazardNote = c.hazard[1];
    if (c.avoidUnderAge !== undefined) ing.avoidUnderAge = c.avoidUnderAge;
    if (c.starch) ing.isStarch = true;
    if (c.juice) ing.isJuice = true;
    if (c.gramsPerCount !== undefined) ing.gramsPerCount = c.gramsPerCount;
    if (SWAP_GROUPS[c.id]) ing.swapGroup = SWAP_GROUPS[c.id];
    ingredients.push(ing);

    c.pk.forEach(([qty, label, cents], i) => {
      const id = `${c.id}#${i + 1}`;
      packageSizes.push({ id, ingredientId: c.id, qtyBase: round(qty, 1), label });
      prices.push({ id, ingredientId: c.id, priceCents: cents, packageQtyBase: round(qty, 1), observedAt: SEED_PRICE_DATE, source: 'seed-estimate' });
    });
    const src: CatalogSource = { ingredientId: c.id, fdcId: food?.fdcId ?? null, usdaDescription: c.usda };
    if (c.note) src.note = c.note;
    sources.push(src);
  }
  return { version: CATALOG_VERSION, source: extract.source, ingredients, packageSizes, prices, sources, problems };
}
