import { describe, expect, it } from 'vitest';
import type { PlannedMeal, Recipe } from '../data/schema';
import { weekPrep } from './prep';
import { library } from './fixtures';

const recipes = new Map<string, Recipe>(library.recipes.map((r) => [r.id, r]));
let n = 0;
const meal = (date: string, recipeId: string, x: Partial<PlannedMeal> = {}): PlannedMeal => ({
  id: `m${n++}`, planId: 'p', slotKey: `${date}:${n}`, date, slot: 'breakfast', group: 'all', kind: 'recipe', recipeId,
  servings: 3, portions: [], locked: false, outcome: 'planned', explanation: '', ...x
});
const start = '2026-12-05';

describe('prep day', () => {
  it('lists make-ahead food, packed lunches and smoothie packs for the week, grouped by recipe, with no days', () => {
    const meals = [
      meal('2026-12-05', 'overnightOats'), meal('2026-12-06', 'overnightOats'),
      meal('2026-12-06', 'bananaOatSmoothie', { smoothie: true, slot: 'snack', servings: 2.5 }),
      meal('2026-12-11', 'bananaOatSmoothie', { smoothie: true, slot: 'snack', servings: 2.5 }),
      meal('2026-12-07', 'friedRice', { slot: 'dinner' }),          // a dinner cooked when it's eaten
      meal('2026-12-08', 'friedRice', { slot: 'lunch', kind: 'leftover' })
    ];
    const items = weekPrep(meals, recipes, start);
    expect(items.map((i) => i.why)).toEqual(['smoothie packs', 'make-ahead']);
    expect(items[0]).toMatchObject({ recipeId: 'bananaOatSmoothie', times: 2, servings: 5 });
    expect(items[1]).toMatchObject({ recipeId: 'overnightOats', times: 2, servings: 6 });
    expect(items.some((i) => i.recipeId === 'friedRice')).toBe(false);
  });

  it('leaves out food that wouldn’t keep from prep day to when it’s eaten, and meals already made', () => {
    const short = [...recipes.values()].find((r) => r.leftoverShelfLifeDays <= 2 && r.packable)!;
    expect(weekPrep([meal('2026-12-10', short.id, { slot: 'lunch', packed: true, daycare: true })], recipes, start)).toEqual([]);
    const ok = weekPrep([meal('2026-12-06', short.id, { slot: 'lunch', packed: true })], recipes, start);
    expect(ok.map((i) => i.why)).toEqual(['packed lunch']);
    expect(weekPrep([meal('2026-12-06', short.id, { slot: 'lunch', packed: true, outcome: 'cooked' })], recipes, start)).toEqual([]);
  });
});
