import { describe, expect, it } from 'vitest';
import type { PlannedMeal, Recipe } from '../data/schema';
import { dayList, sundayPrep, sundayPreps } from './prep';
import { library } from './fixtures';

const recipes = new Map<string, Recipe>(library.recipes.map((r) => [r.id, r]));
let n = 0;
const meal = (date: string, recipeId: string, x: Partial<PlannedMeal> = {}): PlannedMeal => ({
  id: `m${n++}`, planId: 'p', slotKey: `${date}:${n}`, date, slot: 'breakfast', group: 'all', kind: 'recipe', recipeId,
  servings: 3, portions: [], locked: false, outcome: 'planned', explanation: '', ...x
});

describe('Sunday prep', () => {
  it('lists make-ahead food, packed lunches and smoothie packs for the weekdays, grouped by recipe', () => {
    const shelf = recipes.get('overnightOats')!.leftoverShelfLifeDays;
    const meals = [
      meal('2026-12-05', 'overnightOats'),                         // Saturday: cooked that day, not prep
      meal('2026-12-06', 'overnightOats'),                         // Sunday itself
      meal('2026-12-07', 'overnightOats'), meal('2026-12-08', 'overnightOats'),
      meal('2026-12-07', 'bananaOatSmoothie', { smoothie: true, slot: 'snack', servings: 2.5 }),
      meal('2026-12-11', 'bananaOatSmoothie', { smoothie: true, slot: 'snack', servings: 2.5 }),
      meal('2026-12-07', 'friedRice', { slot: 'dinner' }),          // a dinner cooked on its day
      meal('2026-12-08', 'friedRice', { slot: 'lunch', kind: 'leftover' })
    ];
    const { sunday, items } = sundayPrep(meals, recipes, '2026-12-05');
    expect(sunday).toBe('2026-12-06');
    const oats = items.find((i) => i.recipeId === 'overnightOats')!;
    expect(oats.dates).toEqual(['2026-12-07', '2026-12-08'].filter((d) => Number(d.slice(-2)) - 6 <= shelf));
    expect(oats.why).toBe('make-ahead');
    expect(items.find((i) => i.recipeId === 'bananaOatSmoothie')).toMatchObject({ why: 'smoothie packs', servings: 5 });
    expect(items.some((i) => i.recipeId === 'friedRice')).toBe(false);
  });

  it('leaves out food that wouldn’t keep from Sunday to the day it’s eaten', () => {
    const short = [...recipes.values()].find((r) => r.leftoverShelfLifeDays <= 2 && r.packable)!;
    const { items } = sundayPrep([meal('2026-12-10', short.id, { slot: 'lunch', packed: true, daycare: true })], recipes, '2026-12-05');
    expect(items).toEqual([]);
    const ok = sundayPrep([meal('2026-12-07', short.id, { slot: 'lunch', packed: true })], recipes, '2026-12-05').items;
    expect(ok.map((i) => i.why)).toEqual(['packed lunch']);
  });

  it('writes day lists in plain words', () => {
    expect(dayList(['2026-12-07'])).toBe('Mon');
    expect(dayList(['2026-12-08', '2026-12-07'])).toBe('Mon and Tue');
    expect(dayList(['2026-12-07', '2026-12-09', '2026-12-11'])).toBe('Mon, Wed and Fri');
  });

  it('a two-week plan has a prep session each Sunday, each for its own weekdays', () => {
    const meals = [
      meal('2026-12-08', 'bananaOatSmoothie', { smoothie: true, slot: 'snack' }),
      meal('2026-12-15', 'bananaOatSmoothie', { smoothie: true, slot: 'snack' }),
      meal('2026-12-16', 'bananaOatSmoothie', { smoothie: true, slot: 'snack' })
    ];
    const preps = sundayPreps(meals, recipes, '2026-12-05', '2026-12-18');
    expect(preps.map((p) => [p.sunday, p.items[0]!.dates])).toEqual([
      ['2026-12-06', ['2026-12-08']], ['2026-12-13', ['2026-12-15', '2026-12-16']]
    ]);
    expect(sundayPreps(meals, recipes, '2026-12-05', '2026-12-11')).toHaveLength(1);
  });
});
