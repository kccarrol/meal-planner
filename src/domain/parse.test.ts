import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseIngredientLine, parseNumber, plannedQty } from './parse';

describe('parseNumber', () => {
  it.each([
    ['1', 1], ['1.5', 1.5], ['.5', 0.5], ['1/2', 0.5], ['1 1/2', 1.5], ['½', 0.5], ['1½', 1.5], ['¾', 0.75]
  ])('%s → %d', (s, n) => expect(parseNumber(s)).toBeCloseTo(n, 9));

  it('rejects junk and divide-by-zero', () => {
    expect(parseNumber('abc')).toBeUndefined();
    expect(parseNumber('1/0')).toBeUndefined();
  });
});

describe('parseIngredientLine', () => {
  const cases: [string, Partial<ReturnType<typeof parseIngredientLine>>][] = [
    ['1 1/2 cups long-grain rice, rinsed', { qty: 1.5, unit: 'cup', name: 'long-grain rice', note: 'rinsed' }],
    ['2 (15 oz) cans black beans, drained', { qty: 2, unit: 'can', size: { qty: 15, unit: 'oz' }, name: 'black beans', note: 'drained' }],
    ['½ tsp salt', { qty: 0.5, unit: 'tsp', name: 'salt' }],
    ['3 cloves garlic, minced', { qty: 3, unit: 'clove', name: 'garlic', note: 'minced' }],
    ['1-2 tbsp olive oil', { qty: 1, qtyMax: 2, unit: 'tbsp', name: 'olive oil' }],
    ['1 to 2 tablespoons honey', { qty: 1, qtyMax: 2, unit: 'tbsp', name: 'honey' }],
    ['Salt and pepper to taste', { name: 'Salt and pepper', toTaste: true }],
    ['2 large eggs', { qty: 2, name: 'large eggs' }],
    ['1 lb boneless chicken thighs', { qty: 1, unit: 'lb', name: 'boneless chicken thighs' }],
    ['8 fl oz milk', { qty: 8, unit: 'fl oz', name: 'milk' }],
    ['1 T butter', { qty: 1, unit: 'tbsp', name: 'butter' }],
    ['1 t cumin', { qty: 1, unit: 'tsp', name: 'cumin' }],
    ['1 cup cilantro (optional)', { qty: 1, unit: 'cup', name: 'cilantro', optional: true }],
    ['- 2 cups of frozen peas', { qty: 2, unit: 'cup', name: 'frozen peas' }],
    ['1 onion (about 1 cup), diced', { qty: 1, name: 'onion', note: 'diced; about 1 cup' }]
  ];
  it.each(cases)('%s', (line, expected) => {
    expect(parseIngredientLine(line)).toMatchObject(expected);
  });

  it('leaves amount and unit empty when absent', () => {
    expect(parseIngredientLine('Salt and pepper to taste').qty).toBeUndefined();
    expect(parseIngredientLine('2 large eggs').unit).toBeUndefined();
  });

  it('uses the midpoint of a range for planning', () => {
    expect(plannedQty(parseIngredientLine('1-2 tbsp oil'))).toBe(1.5);
  });

  it('never throws and always keeps some text (property)', () => {
    fc.assert(fc.property(fc.string({ maxLength: 60 }), (s) => {
      const p = parseIngredientLine(s);
      expect(p.raw).toBe(s);
      if (p.qty !== undefined) expect(Number.isFinite(p.qty)).toBe(true);
    }));
  });

  it('round-trips generated "<n> <unit> <name>" lines (property)', () => {
    const units = ['cup', 'tbsp', 'tsp', 'oz', 'lb', 'g', 'ml', 'can', 'clove'];
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 500 }),
      fc.constantFrom(...units),
      fc.constantFrom('rice', 'black beans', 'chicken thighs', 'garlic', 'whole milk'),
      (n, u, name) => {
        const p = parseIngredientLine(`${n} ${u} ${name}`);
        expect(p.qty).toBe(n);
        expect(p.unit).toBe(u);
        expect(p.name).toBe(name);
      }
    ));
  });
});
