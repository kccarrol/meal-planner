import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { RecipeIngredient } from '../data/schema';
import { DEFAULT_COST } from './cost';
import { addDays, daysBetween, weekdayOf, weekStart } from './dates';
import { BY_ID, CATALOG } from './fixtures';
import { healthPenaltyCents, healthWord, householdDayScore, personDayScore, produceServingsFor } from './health';
import { buildIndex, matchIngredient, resolveLine, toRecipeIngredient } from './match';
import { formatCents, roundCents } from './money';
import { hazardsForAge, recipeFacts } from './nutrition';
import { cheapestMix } from './packages';
import { childKcalRef, plannedPeople, withinCalorieBand } from './portions';
import { daysLeftAfterPlan, estimateExpiry, isExpiringSoon, keepsPastPlan, leftoverExpiry } from './shelfLife';
import { fromBase, normalizeUnit, singular, toBase } from './units';

const index = buildIndex(CATALOG);

describe('money', () => {
  it('formats cents with dollars and cents', () => {
    expect(formatCents(120)).toBe('$1.20');
    expect(formatCents(-58)).toBe('-$0.58');
    expect(formatCents(784000)).toBe('$7,840.00');
    expect(roundCents(2.5)).toBe(3);
    expect(roundCents(-2.5)).toBe(-3);
  });
});

describe('dates', () => {
  it('adds days across month and DST boundaries', () => {
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(daysBetween('2026-12-05', '2026-12-11')).toBe(6);
  });
  it('finds weekdays and the Sat→Fri plan week', () => {
    expect(weekdayOf('2026-12-05')).toBe('sat');
    expect(weekStart('2026-12-08')).toBe('2026-12-05');
    expect(weekStart('2026-12-05')).toBe('2026-12-05');
    expect(weekStart('2026-12-11')).toBe('2026-12-05');
  });
  it('addDays and daysBetween agree (property)', () => {
    fc.assert(fc.property(fc.integer({ min: -400, max: 400 }), (n) => {
      expect(daysBetween('2026-12-05', addDays('2026-12-05', n))).toBe(n);
    }));
  });
});

describe('units', () => {
  const g = { baseUnit: 'g' as const, unitMap: {} };
  it('normalizes aliases', () => {
    expect(normalizeUnit('Tablespoons')).toBe('tbsp');
    expect(normalizeUnit('T')).toBe('tbsp');
    expect(normalizeUnit('t')).toBe('tsp');
    expect(normalizeUnit('lbs.')).toBe('lb');
    expect(normalizeUnit('banana')).toBeUndefined();
  });
  it('prefers the ingredient unitMap, then standard conversion, else undefined', () => {
    expect(toBase(1, 'cup', BY_ID.get('rice')!)).toBe(185);
    expect(toBase(1, 'can', BY_ID.get('beans')!)).toBe(425);
    expect(toBase(2, 'cloves', BY_ID.get('garlic')!)).toBe(2);
    expect(toBase(1, 'lb', g)).toBeCloseTo(453.59, 2);
    expect(toBase(1, 'cup', g)).toBeUndefined();         // volume → mass needs a density
    expect(toBase(3, undefined, BY_ID.get('egg')!)).toBe(3);
  });
  it('round-trips standard units (property)', () => {
    fc.assert(fc.property(
      fc.double({ min: 0.01, max: 1e4, noNaN: true }),
      fc.constantFrom('oz', 'lb', 'kg', 'g'),
      (q, u) => { expect(fromBase(toBase(q, u, g)!, u)).toBeCloseTo(q, 6); }
    ));
  });
  it('singularizes common plurals', () => {
    expect(singular('tomatoes')).toBe('tomato');
    expect(singular('berries')).toBe('berry');
    expect(singular('eggs')).toBe('egg');
    expect(singular('glass')).toBe('glass');
  });
});

describe('matching', () => {
  it.each([
    ['long-grain rice', 'rice'], ['rice', 'rice'], ['black beans', 'beans'], ['ground cumin', 'cumin'],
    ['boneless chicken thighs', 'chicken'], ['large eggs', 'egg'], ['extra virgin olive oil', 'oil'],
    ['fresh baby spinach', 'spinach'], ['Kosher Salt', 'salt']
  ])('%s → %s', (name, id) => expect(matchIngredient(name, index)?.id).toBe(id));

  it('leaves unknown names unmatched', () => {
    expect(matchIngredient('gochujang', index)).toBeUndefined();
  });

  it('resolves lines to base quantities', () => {
    expect(resolveLine('1 1/2 cups long-grain rice, rinsed', index)).toMatchObject({ qtyBase: 277.5, ingredient: { id: 'rice' } });
    expect(resolveLine('2 (15 oz) cans black beans', index).qtyBase).toBe(850);
    expect(resolveLine('3 cloves garlic', index).qtyBase).toBe(3);
    const salt = resolveLine('salt to taste', index);
    expect(salt.qtyBase).toBe(0);
    expect(salt.issue).toBeUndefined();
    expect(resolveLine('1 cup chicken thighs', index).issue).toBe('unit');
    expect(resolveLine('2 tbsp gochujang', index).issue).toBe('unmatched');
  });

  it('uses the stated can size when the ingredient has no "can" entry', () => {
    expect(resolveLine('2 (14 oz) cans long-grain rice', index).qtyBase).toBeCloseTo(2 * 14 * 28.3495, 2);
  });

  it('marks unmatched lines with a null ingredient id', () => {
    expect(toRecipeIngredient('1 tbsp gochujang', index, 'r1', 'l1').ingredientId).toBeNull();
  });
});

describe('recipe facts', () => {
  const lines = (raws: string[]): RecipeIngredient[] => raws.map((r, i) => toRecipeIngredient(r, index, 'r', `l${i}`));

  it('derives allergens, nut-free and per-serving nutrition', () => {
    const f = recipeFacts({ servings: 4 }, lines(['2 cups long-grain rice', '1 can black beans', '4 large eggs', '1 tsp ground cumin']), BY_ID);
    expect(f.allergens).toEqual(['egg']);
    expect(f.verified).toBe(true);
    expect(f.nutFree).toBe(true);
    expect(f.perServing.kcal).toBeCloseTo((370 * 3.65 + 425 * 0.91 + 4 * 72 + 2.1 * 3.75) / 4, 6);
  });

  it('is not nut-free when unverified or containing peanuts', () => {
    expect(recipeFacts({ servings: 2 }, lines(['1 cup rice', '1 tbsp gochujang']), BY_ID)).toMatchObject({ verified: false, nutFree: false });
    expect(recipeFacts({ servings: 2 }, lines(['1 cup rice', '2 tbsp peanut butter']), BY_ID).nutFree).toBe(false);
  });

  it('counts allergens from optional lines but not their nutrition', () => {
    const f = recipeFacts({ servings: 1 }, lines(['1 cup rice', '1 cup whole milk (optional)']), BY_ID);
    expect(f.allergens).toEqual(['milk']);
    expect(f.perServing.kcal).toBeCloseTo(185 * 3.65, 6);
  });

  it('counts produce in 80 g servings, not potatoes', () => {
    const f = recipeFacts({ servings: 2 }, lines(['160 g baby spinach', '500 g potatoes', '4 cloves garlic']), BY_ID);
    expect(f.produceServingsPerServing).toBeCloseTo((160 + 12) / 80 / 2, 6);
  });

  it('applies young-child hazards by age (honey only under 1)', () => {
    const f = recipeFacts({ servings: 2 }, lines(['1 tbsp honey', '1 cup grapes']), BY_ID);
    expect(hazardsForAge(f, BY_ID, 2).map((h) => h.ingredientId)).toEqual(['grapes']);
    expect(hazardsForAge(f, BY_ID, 0.5).map((h) => h.ingredientId).sort()).toEqual(['grapes', 'honey']);
    expect(hazardsForAge(f, BY_ID, 5)).toEqual([]);
  });

  it('tracks ultra-processed calories', () => {
    const f = recipeFacts({ servings: 1 }, lines(['2 flour tortillas', '1 cup rice']), BY_ID);
    expect(f.nova4KcalPerServing).toBe(280);
  });
});

describe('shelf life', () => {
  it('estimates expiry by location with cautious defaults', () => {
    expect(estimateExpiry(BY_ID.get('chicken')!, 'fridge', '2026-12-05')).toBe('2026-12-07');
    expect(estimateExpiry(BY_ID.get('chicken')!, 'pantry', '2026-12-05')).toBe(addDays('2026-12-05', 180));
    expect(leftoverExpiry('2026-12-08', false)).toBe('2026-12-12');
    expect(leftoverExpiry('2026-12-08', true)).toBe('2027-02-06');
  });
  it('keeps only with ≥ 4 days left after the plan', () => {
    expect(daysLeftAfterPlan('2026-12-14', '2026-12-11')).toBe(3);
    expect(keepsPastPlan('2026-12-14', '2026-12-11')).toBe(false);
    expect(keepsPastPlan('2026-12-15', '2026-12-11')).toBe(true);
    expect(isExpiringSoon('2026-12-10', '2026-12-08')).toBe(true);
    expect(isExpiringSoon('2026-12-07', '2026-12-08')).toBe(false);
  });
});

describe('package mix', () => {
  const opts = [
    { id: 'a', qtyBase: 454, priceCents: 199 },
    { id: 'b', qtyBase: 1361, priceCents: 449 },
    { id: 'c', qtyBase: 2268, priceCents: 699 }
  ];
  it('always covers the need, and true cost never exceeds cash (property)', () => {
    fc.assert(fc.property(
      fc.double({ min: 1, max: 9000, noNaN: true }), fc.integer({ min: -10, max: 400 }), fc.constantFrom(0, 0.5, 0.8, 1),
      (need, days, carry) => {
        const m = cheapestMix(need, opts, days, { ...DEFAULT_COST, carryover: carry })!;
        expect(m.qtyBase).toBeGreaterThanOrEqual(need - 1e-6);
        expect(m.trueCostCents).toBeLessThanOrEqual(m.cashCents + 1e-9);
        expect(m.trueCostCents).toBeGreaterThanOrEqual(m.cashCents * (1 - carry) - 1e-9);
      }
    ), { numRuns: 200 });
  });
  it('is optimal against brute force on small cases (property)', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 5000 }), (need) => {
      const m = cheapestMix(need, opts, -1)!; // no credit → pure cash
      let best = Infinity;
      for (let a = 0; a <= 12; a++) for (let b = 0; b <= 4; b++) for (let c = 0; c <= 3; c++) {
        if (a * 454 + b * 1361 + c * 2268 >= need) best = Math.min(best, a * 199 + b * 449 + c * 699);
      }
      expect(m.cashCents).toBe(best);
    }), { numRuns: 200 });
  });
  it('returns an empty mix for no need and undefined with no options', () => {
    expect(cheapestMix(0, opts, 0)!.cashCents).toBe(0);
    expect(cheapestMix(10, [], 0)).toBeUndefined();
  });
});

describe('health', () => {
  const good = { kcal: 2400, proteinG: 110, carbG: 300, fatG: 80, sodiumMg: 2000, addedSugarG: 30, produceGrams: 450, juiceGrams: 0, nova4Kcal: 200 };
  it('gives full marks to a balanced adult day', () => {
    expect(personDayScore(good).total).toBeCloseTo(100, 6);
    expect(healthWord(personDayScore(good).total)).toBe('Great');
  });
  it('uses toddler ranges and 40 g produce servings', () => {
    const toddler = { kcal: 1000, proteinG: 40, carbG: 125, fatG: 38, sodiumMg: 1100, addedSugarG: 10, produceGrams: 200, juiceGrams: 0, nova4Kcal: 50 };
    expect(personDayScore(toddler, 2).total).toBeCloseTo(100, 6);
    expect(produceServingsFor(toddler, 2)).toBe(5);
  });
  it('caps juice at one serving', () => {
    expect(produceServingsFor({ produceGrams: 0, juiceGrams: 500 })).toBe(1);
  });
  it('stays within 0–100 and never decreases with more produce (property)', () => {
    fc.assert(fc.property(
      fc.record({
        kcal: fc.double({ min: 1, max: 5000, noNaN: true }), proteinG: fc.double({ min: 0, max: 300, noNaN: true }),
        carbG: fc.double({ min: 0, max: 700, noNaN: true }), fatG: fc.double({ min: 0, max: 250, noNaN: true }),
        sodiumMg: fc.double({ min: 0, max: 8000, noNaN: true }), addedSugarG: fc.double({ min: 0, max: 300, noNaN: true }),
        produceGrams: fc.double({ min: 0, max: 1000, noNaN: true }), juiceGrams: fc.double({ min: 0, max: 500, noNaN: true }),
        nova4Kcal: fc.double({ min: 0, max: 5000, noNaN: true })
      }),
      fc.constantFrom(undefined, 2, 6, 15),
      (d, age) => {
        const s = personDayScore(d, age).total;
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(100 + 1e-9);
        expect(personDayScore({ ...d, produceGrams: d.produceGrams + 80 }, age).total).toBeGreaterThanOrEqual(s - 1e-9);
      }
    ));
  });
  it('penalty is bounded by the daily health weight', () => {
    expect(healthPenaltyCents(0, 150)).toBe(150);
    expect(healthPenaltyCents(100, 150)).toBe(0);
    expect(healthPenaltyCents(-20, 150)).toBe(150);
    expect(householdDayScore([])).toBe(0);
  });
});

describe('portions', () => {
  it('adds +400 kcal for breastfeeding and skips infants', () => {
    const p = plannedPeople({
      adults: [{ id: 'a', kcalRef: 2400, breastfeeding: true }],
      kids: [{ id: 'b', ageYears: 0, includeInPlans: true }, { id: 't', ageYears: 2, includeInPlans: true }]
    });
    expect(p.map((x) => [x.id, x.kcalRef])).toEqual([['a', 2800], ['t', 1000]]);
    expect(childKcalRef(10)).toBe(1800);
  });
  it('checks the 85–115% calorie band', () => {
    expect(withinCalorieBand(2380, 2800)).toBe(true);
    expect(withinCalorieBand(2370, 2800)).toBe(false);
    expect(withinCalorieBand(3221, 2800)).toBe(false);
  });
});
