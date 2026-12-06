// The plan as a list of the week's meals (PLAN-25).
import { describe, expect, it } from 'vitest';
import type { PlannedMeal } from '../data/schema';
import { mealListGroups } from './mealList';

let n = 0;
const meal = (date: string, slot: PlannedMeal['slot'], recipeId: string, x: Partial<PlannedMeal> = {}): PlannedMeal => ({
  id: `m${n++}`, planId: 'p', slotKey: `${n}:${slot}`, date, slot, group: 'all', kind: 'recipe', recipeId,
  servings: 3, portions: [], locked: false, outcome: 'planned', explanation: '', ...x
});
const titles: Record<string, string> = { chili: 'Chili', tacos: 'Tacos', oats: 'Oats', soup: 'Soup', smoothie: 'Berry smoothie' };
const title = (id?: string) => titles[id ?? ''] ?? 'A meal';

describe('the week as a list of meals', () => {
  it('groups by kind of meal, counts each dish, keeps leftovers apart, and ignores the days', () => {
    const chili1 = meal('2026-12-07', 'dinner', 'chili');
    const meals = [
      meal('2026-12-05', 'dinner', 'tacos'), chili1, meal('2026-12-10', 'dinner', 'chili', { locked: true }),
      meal('2026-12-08', 'lunch', 'chili', { kind: 'leftover', leftoverOfMealId: chili1.id }),
      meal('2026-12-09', 'lunch', 'soup', { daycare: true, group: 'kids', packed: true }),
      meal('2026-12-06', 'breakfast', 'oats'), meal('2026-12-07', 'breakfast', 'oats'),
      meal('2026-12-07', 'snack', 'smoothie', { smoothie: true })
    ];
    const groups = mealListGroups(meals, title);
    expect(groups.map((g) => [g.label, g.count])).toEqual([['Dinners', 3], ['Lunches', 1], ['Daycare lunches', 1], ['Breakfasts', 2], ['Smoothies', 1]]);
    const dinners = groups[0]!.rows;
    expect(dinners.map((r) => [title(r.recipeId), r.count, r.kept])).toEqual([['Chili', 2, true], ['Tacos', 1, false]]);
    expect(dinners[0]!.mealIds[0]).toBe(chili1.id);           // the first time it's made
    expect(groups[1]!.rows[0]).toMatchObject({ recipeId: 'chili', leftovers: true, count: 1 });
  });

  it('leftovers come after dishes cooked fresh', () => {
    const rows = mealListGroups([
      meal('2026-12-08', 'lunch', 'chili', { kind: 'leftover' }), meal('2026-12-09', 'lunch', 'chili', { kind: 'leftover' }),
      meal('2026-12-10', 'lunch', 'tacos')
    ], title)[0]!.rows;
    expect(rows.map((r) => [title(r.recipeId), r.leftovers, r.count])).toEqual([['Tacos', false, 1], ['Chili', true, 2]]);
  });

  it('dishes to eat soon come first, soonest first; each row counts how many are already settled', () => {
    const rows = mealListGroups([
      meal('2026-12-05', 'dinner', 'tacos'),
      meal('2026-12-06', 'dinner', 'chili', { eatSoon: { by: '2026-12-09', names: ['peppers'] } }),
      meal('2026-12-07', 'dinner', 'chili', { outcome: 'cooked' }),
      meal('2026-12-08', 'dinner', 'soup', { eatSoon: { by: '2026-12-07', names: ['spinach'] } }),
      meal('2026-12-09', 'dinner', 'oats', { eatSoon: { by: '2026-12-06', names: ['milk'] }, outcome: 'cooked' })
    ], title)[0]!.rows;
    expect(rows.map((r) => title(r.recipeId))).toEqual(['Soup', 'Chili', 'Oats', 'Tacos']);
    expect(rows[0]!.eatSoon).toEqual({ by: '2026-12-07', names: ['spinach'] });
    expect(rows[1]).toMatchObject({ count: 2, settled: 1 });
    expect(rows[2]!.eatSoon).toBeUndefined();               // already made: nothing to hurry
  });
});
