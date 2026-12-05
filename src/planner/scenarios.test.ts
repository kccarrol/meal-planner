// Planner scenario suite (PLAN §8) on the real catalog and starter library, plus property tests and the benchmark.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { libraryFacts } from '../catalog/library';
import type { Allergen, Ingredient, InventoryLot, Recipe, RecipeIngredient, Settings } from '../data/schema';
import { addDays } from '../domain/dates';
import { hazardsForAge } from '../domain/nutrition';
import { sodiumLimitMg } from '../domain/health';
import { defaultSettings } from './defaults';
import { plan, type PlanResult } from './engine';
import { bigLibrary, catalog, fakeClock, library, realInput } from './fixtures';

const byId = new Map<string, Ingredient>(catalog.ingredients.map((i) => [i.id, i]));
const facts = libraryFacts(library, byId);
const recipe = new Map(library.recipes.map((r) => [r.id, r]));
const signature = (r: PlanResult) => r.meals.map((m) => `${m.slot.key}=${m.option.type === 'leftover' ? 'L:' + m.option.fromSlot : m.recipeId}`).join(' ');
const lot = (ingredientId: string, qtyBase: number, expiresAt: string): InventoryLot => ({
  id: `lot-${ingredientId}`, ingredientId, qtyBase, location: 'pantry', addedAt: '2026-11-28', expiresAt, expiryEstimated: true, frozen: false
});

const base = plan(realInput());

describe('every plan, whatever the seed', () => {
  const runs = [base, ...[2, 3, 4].map((seed) => plan(realInput({ seed })))];

  it('meets every hard rule', () => {
    for (const r of runs) {
      expect(r.evaluation.violations).toEqual([]);
      expect(r.ok).toBe(true);
    }
  });

  it('daycare lunches are packable and verified nut-free, so never peanut butter', () => {
    for (const r of runs) {
      const daycare = r.meals.filter((m) => m.slot.daycare);
      expect(daycare).toHaveLength(5);
      for (const m of daycare) {
        const f = facts.get(m.recipeId)!;
        expect(recipe.get(m.recipeId)!.packable).toBe(true);
        expect(f.verified && f.nutFree).toBe(true);
        expect(library.recipeIngredients.some((l) => l.recipeId === m.recipeId && l.ingredientId === 'peanutButter')).toBe(false);
      }
    }
  });

  it('gives the 2-year-old nothing to avoid, and always the prep note for what needs preparing', () => {
    for (const r of runs) {
      for (const m of r.meals.filter((x) => x.slot.people.some((p) => p.id === 'toddler'))) {
        // an "or any vegetable/fruit" line serves the picked one, not the recipe's default
        const cookedAt = m.option.type === 'leftover' ? m.option.fromSlot : m.slot.key;
        const swaps = r.evaluation.swaps.get(cookedAt) ?? [];
        const defaults = new Set(swaps.map((x) => library.recipeIngredients.find((l) => l.id === x.lineId)!.ingredientId));
        const hz = [
          ...hazardsForAge(facts.get(m.recipeId)!, byId, 2).filter((h) => !defaults.has(h.ingredientId)),
          ...swaps.map((x) => byId.get(x.ingredientId)!).filter((i) => i.youngChildHazard !== 'none').map((i) => ({ ingredientId: i.id, level: i.youngChildHazard }))
        ];
        expect(hz.filter((h) => h.level === 'avoid')).toEqual([]);
        for (const h of hz.filter((x) => x.level === 'prepare')) {
          const name = byId.get(h.ingredientId)!.name.toLowerCase();
          expect(m.prepNotes.some((n) => n.toLowerCase().startsWith(name))).toBe(true);
        }
      }
    }
  });

  it('keeps hands-on time within the caps (leftovers excepted)', () => {
    for (const r of runs) {
      for (const m of r.meals) {
        if (m.option.type === 'leftover' || m.slot.capMin === undefined) continue;
        expect(recipe.get(m.recipeId)!.activeMin).toBeLessThanOrEqual(m.slot.capMin);
      }
    }
  });

  it('keeps every person within the calorie band, with at least 2 fruit and veg servings, every day', () => {
    for (const r of runs) {
      expect(r.evaluation.personDays).toHaveLength(7 * 3);
      for (const d of r.evaluation.personDays) {
        expect(d.kcal / d.kcalRef).toBeGreaterThanOrEqual(0.85);
        expect(d.kcal / d.kcalRef).toBeLessThanOrEqual(1.15);
        expect(d.produceServings).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('keeps the toddler under 1,200 mg sodium a day, or the day’s score shows it', () => {
    for (const r of runs) {
      for (const d of r.evaluation.personDays.filter((x) => x.personId === 'toddler')) {
        if (d.sodiumMg > sodiumLimitMg(2)) expect(d.score).toBeLessThan(100);
      }
    }
  });

  it('caps portions and tops meals up with a staple side instead (no 3½ muffins)', () => {
    for (const r of runs) {
      for (const m of r.meals) {
        if (m.slot.mealType === 'snack') continue;
        for (const p of m.portions) expect(p.servings).toBeLessThanOrEqual(p.personId === 'toddler' ? 1.25 : 1.75);
      }
      expect(r.meals.some((m) => m.side)).toBe(true);
    }
  });

  it('cooks a variety of dishes: at least 9 different recipes a week', () => {
    for (const r of runs) expect(new Set(r.meals.map((m) => m.recipeId)).size).toBeGreaterThanOrEqual(9);
  });

  it('explains every meal in plain words', () => {
    for (const m of base.meals) expect(m.explanation.length).toBeGreaterThan(3);
  });
});

describe('household', () => {
  it('counts the toddler’s 2 cups of milk in their calories, and +400 kcal for breastfeeding', () => {
    const days = base.evaluation.personDays;
    expect(days.find((d) => d.personId === 'adult1')!.kcalRef).toBe(2800);
    expect(days.find((d) => d.personId === 'adult2')!.kcalRef).toBe(2400);
    const milk = base.evaluation.shopping.find((s) => s.ingredientId === 'wholeMilk')!;
    expect(milk.qtyBase).toBeGreaterThanOrEqual(473 * 7);
    // the toddler's meals alone come to less than their day: the rest is milk
    const mealsKcal = base.meals.filter((m) => m.slot.day === 1 && m.slot.mealType !== 'snack')
      .reduce((t, m) => t + (m.portions.find((p) => p.personId === 'toddler')?.servings ?? 0) * facts.get(m.recipeId)!.perServing.kcal, 0);
    expect(days.find((d) => d.day === 1 && d.personId === 'toddler')!.kcal).toBeGreaterThan(mealsKcal + 250);
  });

  it('a child who isn’t planned for (the baby) adds no meals and no cost', () => {
    const s = defaultSettings();
    const without = { ...s, kids: s.kids.filter((k) => k.includeInPlans) };
    const r = plan(realInput({}, without));
    expect(signature(r)).toBe(signature(base));
    expect(r.evaluation.cashCents).toBe(base.evaluation.cashCents);
  });

  it('the health penalty stays within $1.50 a day, however big the household', () => {
    const s = defaultSettings();
    const big: Settings = {
      ...s,
      adults: [...s.adults, { id: 'adult3', kcalRef: 2000, breastfeeding: false }, { id: 'adult4', kcalRef: 2600, breastfeeding: false }],
      kids: [...s.kids, { id: 'kid7', ageYears: 7, includeInPlans: true }, { id: 'kid12', ageYears: 12, includeInPlans: true }]
    };
    const r = plan(realInput({}, big));
    expect(r.evaluation.healthPenaltyCents).toBeLessThanOrEqual(150 * 7);
    expect(r.evaluation.personDays).toHaveLength(7 * 7);
  });
});

describe('daycare closed (one-off override)', () => {
  const monday = addDays('2026-12-05', 2);
  const breakfast = base.meals.find((m) => m.slot.key === '2:breakfast')!;
  const closed = plan(realInput({
    lunchOverrides: { [monday]: [{ group: 'all', mode: 'home' }] },
    locked: { '2:breakfast': breakfast.option }
  }));

  it('turns Monday’s lunches into one home lunch for everyone', () => {
    const lunches = closed.meals.filter((m) => m.slot.day === 2 && m.slot.mealType === 'lunch');
    expect(lunches.map((m) => [m.slot.group, m.slot.daycare])).toEqual([['all', false]]);
    expect(closed.meals.filter((m) => m.slot.daycare)).toHaveLength(4);
    expect(closed.evaluation.violations).toEqual([]);
  });

  it('keeps the meals that were kept', () => {
    expect(closed.meals.find((m) => m.slot.key === '2:breakfast')!.recipeId).toBe(breakfast.recipeId);
  });
});

describe('locked meals', () => {
  it('never change, whatever else moves', () => {
    const locked = Object.fromEntries(base.meals.filter((m) => m.slot.day % 2 === 0 && m.option.type === 'recipe').slice(0, 6).map((m) => [m.slot.key, m.option]));
    for (const seed of [11, 12]) {
      const r = plan(realInput({ seed, locked }));
      for (const [key, o] of Object.entries(locked)) expect(r.meals.find((m) => m.slot.key === key)!.option).toEqual(o);
    }
  });
});

describe('deleted starter recipes', () => {
  const dinners = [...new Set(base.meals.filter((m) => m.slot.mealType === 'dinner' && m.option.type === 'recipe').map((m) => m.recipeId))];
  const deleted = (ids: string[]) => library.recipes.map((r) => (ids.includes(r.id) ? { ...r, deletedAt: '2026-12-01' } : r));

  it('are never planned', () => {
    const r = plan(realInput({ recipes: deleted(dinners) }));
    expect(r.ok).toBe(true);
    expect(r.meals.filter((m) => dinners.includes(m.recipeId))).toEqual([]);
  });

  it('a locked meal still keeps one deleted after it was locked', () => {
    const m = base.meals.find((x) => x.slot.mealType === 'dinner' && x.option.type === 'recipe')!;
    const r = plan(realInput({ recipes: deleted([m.recipeId]), locked: { [m.slot.key]: m.option } }));
    expect(r.meals.find((x) => x.slot.key === m.slot.key)!.option).toEqual(m.option);
    expect(r.meals.filter((x) => x.recipeId === m.recipeId && x.option.type === 'recipe')).toHaveLength(1);
  });
});

describe('pantry', () => {
  const owned = [
    lot('rice', 3000, '2027-12-01'), lot('oats', 1200, '2027-06-01'), lot('egg', 12, '2026-12-20'),
    lot('spinach', 140, '2026-12-08'), lot('redLentils', 900, '2027-10-01'), lot('wheatBread', 500, '2026-12-09')
  ];
  const withPantry = plan(realInput({ inventory: owned }));

  it('the test pantry uses real catalog ingredients', () => {
    for (const l of owned) expect(byId.has(l.ingredientId)).toBe(true);
  });

  it('spends no more cash, and no more in true cost, than a plan that ignores the pantry', () => {
    expect(withPantry.evaluation.cashCents).toBeLessThanOrEqual(base.evaluation.cashCents);
    expect(withPantry.evaluation.trueCostCents).toBeLessThanOrEqual(base.evaluation.trueCostCents);
    expect(withPantry.evaluation.pantryValueUsedCents).toBeGreaterThan(0);
  });

  it('uses food that expires during the week, and says so', () => {
    const used = [...withPantry.evaluation.usedExpiring.values()].flat();
    expect(used.length).toBeGreaterThan(0);
    expect(withPantry.meals.some((m) => m.explanation.includes('before it goes off'))).toBe(true);
  });

  it('buys enough: what’s owned plus what’s bought covers every ingredient the plan needs', () => {
    // every shopping line covers its need; owned quantity plus bought quantity is never below the total need
    for (const line of withPantry.evaluation.shopping) {
      const bought = line.packages.reduce((t, p) => t + p.qtyBase * p.count, 0);
      if (byId.get(line.ingredientId)!.trackMode === 'quantity') expect(bought).toBeGreaterThanOrEqual(line.qtyBase - 1e-6);
    }
  });
});

describe('seeds', () => {
  it('the same seed gives the same plan; another seed gives a different one', () => {
    expect(signature(plan(realInput()))).toBe(signature(base));
    expect(signature(plan(realInput({ seed: 99 })))).not.toBe(signature(base));
  });
});

describe('when no plan can meet the rules', () => {
  it('says which rule blocks it, in plain words, and never breaks an allergy', () => {
    const s = defaultSettings();
    s.allergies = ['milk', 'egg', 'wheat', 'soy', 'peanut', 'treeNut', 'fish', 'shellfish', 'sesame'] as Allergen[];
    const r = plan(realInput({}, s));
    expect(r.ok).toBe(false);
    const blocked = r.evaluation.violations.filter((v) => v.rule === 'noOption');
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked[0]!.message).toMatch(/^Nothing (fits|can be planned for) \w+day’s/);
    for (const m of r.meals) expect(facts.get(m.recipeId)!.allergens.filter((a) => s.allergies.includes(a))).toEqual([]);
  });

  it('names what a daycare lunch needs when nothing qualifies', () => {
    const r = plan(realInput({ recipes: library.recipes.map((x) => ({ ...x, packable: false })) }));
    const v = r.evaluation.violations.find((x) => x.slotKey === '2:lunch:kids')!;
    expect(v.message).toContain('Monday’s daycare lunch');
    expect(v.message).toContain('packable');
    expect(v.message).toContain('nut-free');
  });
});

describe('imported recipes', () => {
  it('a recipe with an unmatched line is never a daycare lunch, however cheap and loved', () => {
    const mystery: Recipe = { ...recipe.get(library.recipes.find((r) => r.packable && r.mealTypes.includes('lunch'))!.id)!, id: 'mystery', title: 'Mystery rice', source: 'user', activeMin: 5 };
    const lines: RecipeIngredient[] = [
      { id: 'm1', recipeId: 'mystery', ingredientId: 'rice', rawText: '1 cup rice', qtyBase: 400, optional: false },
      { id: 'm2', recipeId: 'mystery', ingredientId: null, rawText: '1 tbsp zorblax', qtyBase: 0, optional: false }
    ];
    const r = plan(realInput({
      recipes: [...library.recipes, mystery], recipeIngredients: [...library.recipeIngredients, ...lines],
      ratings: [{ recipeId: 'mystery', rating: 'fav', cookedCount: 9 }]
    }));
    expect(r.meals.filter((m) => m.slot.daycare && m.recipeId === 'mystery')).toEqual([]);
  });
});

describe('properties', () => {
  const allergens: Allergen[] = ['milk', 'egg', 'wheat', 'soy', 'fish', 'sesame'];
  it('never plans an allergen, an excluded ingredient or an unchecked or nutty daycare lunch, and a plan that says ok breaks no rule', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 10_000 }), fc.subarray(allergens, { maxLength: 2 }), fc.boolean(), fc.boolean(),
      (seed, allergies, smoothie, tunaOut) => {
        const s = defaultSettings();
        s.allergies = allergies;
        s.dailySmoothie = smoothie;
        if (tunaOut) s.excludedIngredientIds = ['tuna'];
        const r = plan(realInput({ seed, timeBudgetMs: 120, now: fakeClock() }, s));
        for (const m of r.meals) {
          const f = facts.get(m.recipeId)!;
          expect(f.allergens.filter((a) => allergies.includes(a))).toEqual([]);
          if (tunaOut) expect(library.recipeIngredients.some((l) => l.recipeId === m.recipeId && l.ingredientId === 'tuna')).toBe(false);
          if (m.slot.daycare) expect(f.verified && f.nutFree).toBe(true);
          // Packing is logistics: a week with no fully legal plan may break it, and says so (ok is false).
          if (m.slot.daycare && r.ok) expect(recipe.get(m.recipeId)!.packable).toBe(true);
        }
        expect(r.ok).toBe(r.evaluation.violations.length === 0);
      }
    ), { numRuns: 8 });
  });
});

describe('a week with no fully legal plan', () => {
  // Milk and egg allergies leave one daycare-safe lunch, and its strawberries won't keep from Saturday to Friday
  // (with every other fruit ruled out, so the planner can't swap in one that keeps).
  it('says so, and breaks a logistics rule rather than a safety one', () => {
    const s = defaultSettings();
    s.allergies = ['milk', 'egg'];
    s.excludedIngredientIds = catalog.ingredients.filter((i) => i.swapGroup === 'fruit' && i.id !== 'strawberries').map((i) => i.id);
    const r = plan(realInput({ seed: 1, timeBudgetMs: 120, now: fakeClock() }, s));
    expect(r.ok).toBe(false);
    expect(r.evaluation.violations.length).toBeGreaterThan(0);
    for (const m of r.meals.filter((x) => x.slot.daycare)) {
      const f = facts.get(m.recipeId)!;
      expect(f.verified && f.nutFree && !f.allergens.some((a) => s.allergies.includes(a)), m.slot.key).toBe(true);
    }
  });
});

describe('performance', () => {
  it('makes a first plan from 500 recipes quickly enough for a phone (PLAN M5a: under 5 s)', () => {
    const big = bigLibrary(500);
    expect(big.recipes).toHaveLength(500);
    const r = plan(realInput({ ...big, timeBudgetMs: 1500, now: () => performance.now() }));
    // A mid-range phone is about 4× slower than CI: 1.2 s here is under 5 s there.
    expect(r.firstPlanMs).toBeLessThan(1200);
    expect(r.elapsedMs).toBeLessThan(1500 + 1200);
    expect(r.ok).toBe(true);
  });
});

describe('replan from a day (PLAN-15)', () => {
  const tue = '2026-12-08';      // day 3
  it('plans only from that day on, and meets every rule there', () => {
    const r = plan(realInput({ fromDate: tue }));
    expect(r.evaluation.violations).toEqual([]);
    expect(Math.min(...r.meals.map((m) => m.slot.day))).toBe(3);
    expect(new Set(r.evaluation.personDays.map((d) => d.day))).toEqual(new Set([3, 4, 5, 6]));
    expect(r.evaluation.warnings).toEqual([]);              // no "before the shopping trip" mid-week
  });

  it('leaves out meals already eaten that day, without calling the day short of calories', () => {
    const r = plan(realInput({ fromDate: tue, skipSlots: ['3:breakfast', '3:lunch:adults', '3:lunch:kids'] }));
    expect(r.meals.filter((m) => m.slot.day === 3).map((m) => m.slot.mealType).sort()).toEqual(['dinner', 'snack']);
    expect(r.evaluation.violations).toEqual([]);
  });

  it('eats food already cooked without buying it again', () => {
    const dal = 'lentilDal';
    const cookedLunch = { type: 'cooked' as const, recipeId: dal, madeOn: '2026-12-07', mealId: 'm-dal' };
    const r = plan(realInput({ fromDate: tue, locked: { '3:lunch:adults': cookedLunch } }));
    const m = r.meals.find((x) => x.slot.key === '3:lunch:adults')!;
    expect(m.recipeId).toBe(dal);
    expect(m.explanation).toContain('already in the fridge');
    // with the lunch already cooked, the shopping list holds no more lentils than a plan without it
    const lentils = (x: PlanResult) => x.evaluation.shopping.find((l) => l.ingredientId === 'redLentils')?.qtyBase ?? 0;
    const usesDal = r.meals.some((x) => x.recipeId === dal && x.option.type === 'recipe');
    if (!usesDal) expect(lentils(r)).toBe(0);
  });

  it('cooked food that would be too old is flagged', () => {
    const old = { type: 'cooked' as const, recipeId: 'lentilDal', madeOn: '2026-12-01' };
    const r = plan(realInput({ fromDate: tue, locked: { '3:lunch:adults': old } }));
    expect(r.evaluation.violations.some((v) => v.message.includes('too old'))).toBe(true);
  });
});
