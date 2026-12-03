import { describe, expect, it } from 'vitest';
import type { Ingredient } from '../data/schema';
import { buildIndex, resolveLine } from '../domain/match';
import { SPIKE_RECIPE_INGREDIENTS } from '../planner/spikeData';
import { buildCatalog, volumeWeights, type Catalog, type UsdaExtract } from './build';
import catalogJson from './catalog.json';
import { CURATED } from './curated';
import extractJson from './usda-extract.json';
import { expectedAllergens, MIN_INGREDIENTS, validateCatalog } from './validate';

const catalog = catalogJson as unknown as Catalog;
const extract = extractJson as unknown as UsdaExtract;
const byId = new Map<string, Ingredient>(catalog.ingredients.map((i) => [i.id, i]));
const get = (id: string) => byId.get(id)!;

describe('starter catalog (M2a)', () => {
  it('passes validation', () => {
    expect(validateCatalog(catalog, CURATED)).toEqual([]);
  });

  it('is up to date with the curated list and the USDA extract', () => {
    const { problems, ...fresh } = buildCatalog(CURATED, extract);
    expect(problems).toEqual([]);
    expect(fresh).toEqual(catalog);
  });

  it(`has at least ${MIN_INGREDIENTS} ingredients, each with nutrition, shelf life, a package and a price`, () => {
    expect(catalog.ingredients.length).toBeGreaterThanOrEqual(MIN_INGREDIENTS);
    const priced = new Set(catalog.prices.map((p) => p.ingredientId));
    const packaged = new Set(catalog.packageSizes.map((p) => p.ingredientId));
    for (const i of catalog.ingredients) {
      expect(priced.has(i.id) && packaged.has(i.id), i.id).toBe(true);
      expect(Object.keys(i.shelfLifeDays).length, i.id).toBeGreaterThan(0);
    }
  });

  it('matches USDA reference values after unit scaling', () => {
    expect(get('banana').nutrition.kcal).toBeCloseTo(105, 0);           // 1 medium banana (118 g)
    expect(get('egg').nutrition.proteinG).toBeCloseTo(6.3, 1);           // 1 large egg (50 g)
    expect(get('wholeMilk').nutrition.kcal).toBeCloseTo(62.8, 0);        // per 100 ml at 1.03 g/ml
    expect(get('salt').nutrition.sodiumMg).toBe(38758);
    expect(get('honey').nutrition.addedSugarG).toBeGreaterThan(80);       // all of honey's sugar is added
    expect(get('banana').nutrition.addedSugarG).toBe(0);
  });

  it('gives count items weight units so "1 lb apples" converts', () => {
    expect(get('apple').unitMap['lb']).toBeCloseTo(453.59237 / 182, 2);
  });

  it('tags allergens a daycare nut-free check depends on', () => {
    expect(get('peanutButter').allergens).toContain('peanut');
    expect(get('almonds').allergens).toContain('treeNut');
    expect(get('granola').allergens).toContain('treeNut');               // conservative: usually made with nuts
    expect(get('sunButter').allergens).toEqual([]);                      // the nut-free spread
    expect(get('hummus').allergens).toContain('sesame');
    expect(get('soySauce').allergens).toEqual(['soy', 'wheat']);
  });

  it('flags young-child hazards', () => {
    expect(get('grapes').youngChildHazard).toBe('prepare');
    expect(get('popcorn')).toMatchObject({ youngChildHazard: 'avoid', avoidUnderAge: 4 });
    expect(get('honey')).toMatchObject({ youngChildHazard: 'avoid', avoidUnderAge: 1 });
    expect(get('hotDogs').hazardNote).toMatch(/quarter/);
  });

  it('every spike recipe line resolves against the real catalog', () => {
    const index = buildIndex(catalog.ingredients);
    const unmatched = SPIKE_RECIPE_INGREDIENTS
      .map((l) => ({ line: l.rawText, res: resolveLine(l.rawText, index) }))
      .filter((x) => x.res.issue === 'unmatched')
      .map((x) => x.line);
    expect(unmatched).toEqual([]);
  });
});

describe('catalog helpers', () => {
  it('reads cup/tbsp/tsp weights from USDA portion rows', () => {
    expect(volumeWeights([
      { amount: 1, modifier: 'cup, chopped', grams: 160 },
      { amount: 1, modifier: 'cup', grams: 150 },
      { amount: 2, modifier: 'tbsp', grams: 20 },
      { amount: 1, modifier: 'medium', grams: 110 }
    ])).toEqual({ cup: 150, tbsp: 10 });
  });

  it('infers allergens from words, without false hits on look-alikes', () => {
    expect(expectedAllergens(['butternut squash'])).toEqual([]);
    expect(expectedAllergens(['eggplant'])).toEqual([]);
    expect(expectedAllergens(['cream cheese'])).toEqual(['milk']);
    expect(expectedAllergens(['egg noodles'])).toEqual(['egg', 'wheat']);
  });

  it('reports a curated row whose USDA food is missing', () => {
    const { problems } = buildCatalog([{ ...CURATED[0]!, usda: 'Not a food' }], extract);
    expect(problems[0]).toMatch(/not in extract/);
  });
});
