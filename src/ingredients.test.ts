import { describe, expect, it } from 'vitest';
import { formatAmount, normalizeName, parseLine } from './ingredients';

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

describe('names and amounts', () => {
  it('compares names without plurals or size words', () => {
    expect(normalizeName('2 Ripe Bananas')).toBe('2 banana');
    expect(normalizeName('diced tomatoes')).toBe('diced tomato');
  });
  it('reads fluid ounces', () => expect(parseLine('32 fl oz chicken broth')).toEqual({ qty: 32, unit: 'fl oz', name: 'chicken broth', optional: false }));
  it('rounds up to buyable amounts', () => {
    expect(formatAmount(1.1, 'tbsp')).toBe('1 ¼ tbsp');
    expect(formatAmount(2.2, '')).toBe('3');
    expect(formatAmount(2, 'can')).toBe('2 cans');
  });
});
