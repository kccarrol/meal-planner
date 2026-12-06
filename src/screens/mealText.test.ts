import { describe, expect, it } from 'vitest';
import { andList, eatSoonText } from './mealText';

describe('eat-soon notes (meals aren’t tied to days)', () => {
  const start = '2026-12-05';
  it('before the week starts, counts from shopping day', () => {
    expect(eatSoonText({ by: '2026-12-07', names: ['salmon', 'berries'] }, start, '2026-12-04')).toBe('Eat in the first 3 days: salmon and berries');
    expect(eatSoonText({ by: start, names: ['fish'] }, start, start)).toBe('Eat on shopping day: fish');
  });
  it('once it’s under way, counts from today', () => {
    expect(eatSoonText({ by: '2026-12-08', names: ['spinach'] }, start, '2026-12-06')).toBe('Eat in the next 3 days: spinach');
    expect(eatSoonText({ by: '2026-12-08', names: ['spinach'] }, start, '2026-12-08')).toBe('Eat today: spinach');
    expect(eatSoonText({ by: '2026-12-07', names: ['spinach'] }, start, '2026-12-08')).toBe('Eat first (may be past its best): spinach');
  });
  it('lists food in plain words', () => {
    expect(andList(['a', 'b', 'c'])).toBe('a, b and c');
  });
});
