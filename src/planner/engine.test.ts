import { describe, expect, it } from 'vitest';
import { weekdayOf } from '../domain/dates';
import { recipeFacts } from '../domain/nutrition';
import { defaultSettings } from './defaults';
import { plan, type PlannerInput } from './engine';
import {
  SPIKE_INGREDIENTS, SPIKE_PRICES, SPIKE_RECIPE_INGREDIENTS, SPIKE_RECIPES, SPIKE_STORES, SPIKE_UNRESOLVED, spikeInventory
} from './spikeData';

/** A fake clock makes the time budget (and so the whole run) deterministic. */
function fakeClock(step = 1) {
  let t = 0;
  return () => (t += step);
}

function input(over: Partial<PlannerInput> = {}): PlannerInput {
  return {
    startDate: '2026-12-05', seed: 7, settings: defaultSettings(), ingredients: SPIKE_INGREDIENTS, recipes: SPIKE_RECIPES,
    recipeIngredients: SPIKE_RECIPE_INGREDIENTS, inventory: spikeInventory(), prices: SPIKE_PRICES, stores: SPIKE_STORES,
    ratings: [], timeBudgetMs: 600, now: fakeClock(), ...over
  };
}

const byId = new Map(SPIKE_INGREDIENTS.map((i) => [i.id, i]));
const recipe = new Map(SPIKE_RECIPES.map((r) => [r.id, r]));
const facts = (rid: string) =>
  recipeFacts(recipe.get(rid)!, SPIKE_RECIPE_INGREDIENTS.filter((l) => l.recipeId === rid), byId);

describe('planner spike data', () => {
  it('every recipe line resolves to a catalog ingredient', () => {
    expect(SPIKE_UNRESOLVED).toEqual([]);
  });
});

describe('planner', () => {
  const result = plan(input());
  const meals = result.meals;

  it('meets every hard rule on the spike data', () => {
    expect(result.evaluation.violations).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('plans every slot: 7 breakfasts, dinners and snacks, plus 2 weekend + 10 weekday lunches', () => {
    const count = (t: string) => meals.filter((m) => m.slot.mealType === t).length;
    expect([count('breakfast'), count('dinner'), count('snack'), count('lunch')]).toEqual([7, 7, 7, 12]);
  });

  it('daycare lunches are packable and verified nut-free', () => {
    const daycare = meals.filter((m) => m.slot.daycare);
    expect(daycare).toHaveLength(5);
    for (const m of daycare) {
      expect(recipe.get(m.recipeId)!.packable).toBe(true);
      expect(facts(m.recipeId).nutFree).toBe(true);
    }
  });

  it('keeps weeknight dinners ≤ 45 min and weekday breakfasts ≤ 15 min (leftovers excepted)', () => {
    for (const m of meals) {
      if (m.option.type === 'leftover') continue;
      const wd = weekdayOf(m.slot.date);
      const weekday = wd !== 'sat' && wd !== 'sun';
      const r = recipe.get(m.recipeId)!;
      if (weekday && m.slot.mealType === 'dinner') expect(r.activeMin).toBeLessThanOrEqual(45);
      if (weekday && m.slot.mealType === 'breakfast') expect(r.activeMin).toBeLessThanOrEqual(15);
    }
  });

  it('leftovers come from an earlier dinner, or a batch-cooked packed lunch, within 4 days', () => {
    for (const m of meals) {
      if (m.option.type !== 'leftover') continue;
      const src = meals.find((x) => x.slot.key === (m.option as { fromSlot: string }).fromSlot)!;
      expect(src.option.type).toBe('recipe');
      if (src.slot.mealType !== 'dinner') expect([src.slot.mealType, m.slot.packed]).toEqual(['lunch', true]);
      expect(m.slot.day - src.slot.day).toBeGreaterThan(0);
      expect(m.slot.day - src.slot.day).toBeLessThanOrEqual(4);
    }
  });

  it('uses the spinach and ricotta that expire early in the week', () => {
    const used = [...result.evaluation.usedExpiring.values()].flat();
    expect(used).toContain('baby spinach');
    expect(used).toContain('ricotta');
  });

  it('is deterministic for the same seed', () => {
    const again = plan(input());
    expect(again.meals.map((m) => m.recipeId)).toEqual(meals.map((m) => m.recipeId));
    expect(again.evaluation.score).toBe(result.evaluation.score);
  });

  it('never plans peanuts when the household has a peanut allergy', () => {
    const s = defaultSettings();
    s.allergies = ['peanut'];
    const r = plan(input({ settings: s }));
    for (const m of r.meals) expect(facts(m.recipeId).allergens).not.toContain('peanut');
  });

  it('a cash-tight week minimizes cash: no carryover credit, true cost = cash', () => {
    const s = defaultSettings();
    s.pantryCarryoverFactor = 0;
    const r = plan(input({ settings: s }));
    expect(r.evaluation.creditCents).toBe(0);
    expect(r.evaluation.trueCostCents).toBeCloseTo(r.evaluation.cashCents, 6);
  });

  it('keeps a kept ("locked") meal', () => {
    const r = plan(input({ locked: { '3:dinner': { type: 'recipe', recipeId: 'sheetPan' } } }));
    expect(r.meals.find((m) => m.slot.key === '3:dinner')!.recipeId).toBe('sheetPan');
  });

  it('only uses the second store when it saves at least $5', () => {
    const stores = new Set(result.evaluation.shopping.map((l) => l.storeId));
    if (stores.size > 1) {
      const s = defaultSettings();
      s.secondStoreMinSavingsCents = 1_000_000;
      const r = plan(input({ settings: s }));
      expect(new Set(r.evaluation.shopping.map((l) => l.storeId)).size).toBe(1);
    }
  });

  it('finishes within the 5-second budget on the real clock', () => {
    const r = plan(input({ now: undefined, timeBudgetMs: 2000 }));
    expect(r.elapsedMs).toBeLessThan(5000);
    expect(r.ok).toBe(true);
  });
});
