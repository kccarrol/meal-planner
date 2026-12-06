import { describe, expect, it } from 'vitest';
import type { PlannedMeal } from '../data/schema';
import { mealOrder } from './mealText';

const meal = (slot: PlannedMeal['slot'], extra: Partial<PlannedMeal> = {}) => ({ slot, group: 'all', ...extra }) as PlannedMeal;

describe('mealOrder', () => {
  it('puts the daily smoothie right after breakfast, before lunch, dinner and the snack', () => {
    const day = [meal('snack'), meal('dinner'), meal('snack', { smoothie: true }), meal('lunch'), meal('breakfast')];
    const sorted = [...day].sort((a, b) => mealOrder(a) - mealOrder(b));
    expect(sorted.map((m) => (m.smoothie ? 'smoothie' : m.slot))).toEqual(['breakfast', 'smoothie', 'lunch', 'dinner', 'snack']);
  });
});
