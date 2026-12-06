import { describe, expect, it } from 'vitest';
import { formatAmount, inPantry, normalizeName, pantryIndex, parseLine, shoppingList } from './ingredients';

describe('parseLine', () => {
  it.each([
    ['1 1/2 cups rolled oats', { qty: 1.5, unit: 'cup', name: 'rolled oats', optional: false }],
    ['1 can black beans, drained', { qty: 1, unit: 'can', name: 'black beans', optional: false }],
    ['2 (15 oz) cans diced tomatoes', { qty: 2, unit: 'can', name: 'diced tomatoes', optional: false }],
    ['½ tsp salt', { qty: 0.5, unit: 'tsp', name: 'salt', optional: false }],
    ['8 eggs', { qty: 8, name: 'eggs', optional: false }],
    ['1 tbsp honey (optional)', { qty: 1, unit: 'tbsp', name: 'honey', optional: true }],
    ['salt and pepper to taste', { name: 'salt and pepper', optional: false }],
    ['1-2 cloves garlic', { qty: 1, unit: 'clove', name: 'garlic', optional: false }]
  ])('%s', (raw, want) => expect(parseLine(raw)).toEqual(want));
});

describe('pantry matching', () => {
  const pantry = pantryIndex(['Milk', 'Eggs', 'rice']);
  it('covers more specific names and plurals', () => {
    expect(normalizeName('2 Ripe Bananas')).toBe('2 banana');
    expect(inPantry(normalizeName('whole milk'), pantry)).toBe(true);
    expect(inPantry(normalizeName('egg'), pantry)).toBe(true);
    expect(inPantry(normalizeName('long-grain rice'), pantry)).toBe(true);
    expect(inPantry(normalizeName('cheddar'), pantry)).toBe(false);
  });
  it('never asks you to buy water', () => expect(inPantry('water', [])).toBe(true));
});

describe('shoppingList', () => {
  it('adds up across recipes, scales, and skips what you have', () => {
    const list = shoppingList([
      { title: 'Oats', ingredients: ['1 cup rolled oats', '2 cups milk', '2 bananas'], scale: 2 },
      { title: 'Smoothie', ingredients: ['1 banana', '1 cup frozen berries', '1 tbsp honey (optional)'], scale: 1 }
    ], pantryIndex(['milk']));
    expect(list).toEqual([
      { key: 'banana', name: 'bananas', amount: '5', recipes: ['Oats', 'Smoothie'] },
      { key: 'frozen berry', name: 'frozen berries', amount: '1 cup', recipes: ['Smoothie'] },
      { key: 'rolled oat', name: 'rolled oats', amount: '2 cups', recipes: ['Oats'] }
    ]);
  });
  it('keeps different units apart and rounds up to buyable amounts', () => {
    const [beans] = shoppingList([
      { title: 'A', ingredients: ['1 can black beans'], scale: 1.5 },
      { title: 'B', ingredients: ['1 cup black beans'], scale: 0.3 }
    ], []);
    expect(beans!.amount).toBe('2 cans + ½ cup');
    expect(formatAmount(1.1, 'tbsp')).toBe('1 ¼ tbsp');
  });
});
