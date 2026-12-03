// DESIGN §5.1 worked examples E1–E8, run against the real M1 modules (PLAN M1 exit criterion).
import { describe, expect, it } from 'vitest';
import { carryoverCreditCents, DEFAULT_COST, drawdownCents, trueCostCents, wastePenaltyCents } from './cost';
import { healthPenaltyCents, householdDayScore } from './health';
import { cheapestMix } from './packages';
import { mealPortions, plannedPeople } from './portions';
import { fromBase, toBase } from './units';

const LB = toBase(1, 'lb', { baseUnit: 'g', unitMap: {} })!;
const cents = (x: number) => Math.round(x);

describe('worked examples (DESIGN §5.1)', () => {
  it('E1: owned dried beans ($1.50/lb, keeps a year) cost $1.20 vs $3.60 for 4 cans', () => {
    expect(cents(drawdownCents(150, 365))).toBe(120);
    expect(4 * 90).toBe(360);
  });

  it('E2: owned spinach expiring before plan end is free to use; spoiling it costs a $0.90 penalty', () => {
    expect(drawdownCents(180, -2)).toBe(0);
    expect(wastePenaltyCents(180)).toBe(90);
  });

  it('E3: buying a 10 oz bag for 7 oz with the rest spoiling costs the full $1.80 (no double count)', () => {
    const oz = toBase(1, 'oz', { baseUnit: 'g', unitMap: {} })!;
    const mix = cheapestMix(7 * oz, [{ id: 'bag10', qtyBase: 10 * oz, priceCents: 180 }], -1)!;
    expect(mix.cashCents).toBe(180);
    expect(mix.creditCents).toBe(0);
    expect(mix.trueCostCents).toBe(180);
  });

  it('E4: 5 lb rice for $4.50, need 2 lb: credit $2.16, true cost $2.34', () => {
    const mix = cheapestMix(2 * LB, [{ id: 'rice5', qtyBase: 5 * LB, priceCents: 450 }], 300)!;
    expect(cents(mix.creditCents)).toBe(216);
    expect(cents(mix.trueCostCents)).toBe(234);
  });

  it('E5: family pack wins on true cost ($5.07) but small packs win in a cash-tight week', () => {
    const opts = [
      { id: 'lb1', qtyBase: LB, priceCents: 229 },
      { id: 'lb5', qtyBase: 5 * LB, priceCents: 745 }
    ];
    const normal = cheapestMix(3 * LB, opts, 90)!;
    expect(normal.counts).toEqual([{ id: 'lb5', count: 1 }]);
    expect(cents(normal.trueCostCents)).toBe(507);
    expect(normal.cashCents - 3 * 229).toBe(58);

    const tight = cheapestMix(3 * LB, opts, 90, { ...DEFAULT_COST, carryover: 0 })!;
    expect(tight.counts).toEqual([{ id: 'lb1', count: 3 }]);
    expect(tight.cashCents).toBe(687);
  });

  it('E6: household day score 76.84 gives a $0.35 penalty', () => {
    const score = householdDayScore([
      { kcalRef: 2800, score: 80 }, { kcalRef: 2400, score: 76 }, { kcalRef: 1000, score: 70 }
    ]);
    expect(score).toBeCloseTo(76.84, 2);
    expect(cents(healthPenaltyCents(score, 150))).toBe(35);
  });

  it('E7: +6 health points are worth $0.09, so a +$3.20 swap is not chosen automatically', () => {
    const gain = healthPenaltyCents(70, 150) - healthPenaltyCents(76, 150);
    expect(cents(gain)).toBe(9);
    expect(320 - gain).toBeGreaterThan(0);
  });

  it('E8: pasta bake dinner = 2,070 kcal → 4.93 servings → scale 0.82 of a 6-serving recipe', () => {
    const people = plannedPeople({
      adults: [{ id: 'a1', kcalRef: 2400, breastfeeding: true }, { id: 'a2', kcalRef: 2400, breastfeeding: false }],
      kids: [{ id: 'k1', ageYears: 2, includeInPlans: true }, { id: 'k2', ageYears: 0, includeInPlans: false }]
    });
    expect(people.map((p) => p.kcalRef)).toEqual([2800, 2400, 1000]);
    const m = mealPortions(people, 'dinner', 420, 6);
    expect(m.totalServings * 420).toBeCloseTo(2070, 6);
    expect(m.totalServings).toBeCloseTo(4.93, 2);
    expect(m.scale).toBeCloseTo(0.82, 2);
  });

  it('credit and drawdown share one rule: keeps ≥ 4 days after the plan', () => {
    expect(carryoverCreditCents(100, 3)).toBe(0);
    expect(carryoverCreditCents(100, 4)).toBe(80);
    expect(trueCostCents({ cashCents: 450, drawdownCents: 0, creditCents: 216, wastePenaltyCents: 0 })).toBe(234);
    expect(fromBase(LB, 'oz')).toBeCloseTo(16, 9);
  });
});
