// Real Open Food Facts records (barcode-fixtures/) against the real catalog: M8's "common products scan to the
// correct ingredient and package size".
import { describe, expect, it } from 'vitest';
import { unitsFor } from '../data/inventory';
import { catalog } from '../data/testDb';
import records from './barcode-fixtures/off-products.json';
import { buildIndex } from './match';
import { guessIngredient, packageAmount, packageQtyBase, readOffRecord, readSize, type OffRecord } from './offProduct';

const index = buildIndex(catalog.ingredients);
const byId = new Map(catalog.ingredients.map((i) => [i.id, i]));
const record = (code: string) => (records as OffRecord[]).find((r) => r.code === code)!;
const scan = (code: string) => readOffRecord(record(code))!;

describe('reading Open Food Facts records', () => {
  // barcode → ingredient, package in base units (g / ml / count), as the add sheet shows it
  const cases: [string, string, number | undefined, string | undefined][] = [
    ['0078742351865', 'wholeMilk', 3785, '1 gallon'],
    ['0811620020169', 'wholeMilk', 1538, '52 fl oz'],
    ['0861745000010', 'egg', 12, '12 count'],
    ['0078742127088', 'egg', 36, '36 count'],
    ['0039400018803', 'blackBeans', 425, '15 oz'],
    ['0041331124669', 'blackBeans', 439, '15.5 oz'],
    ['0051500255162', 'peanutButter', 454, '16 oz'],
    ['0096619555505', 'peanutButter', 794, '793.8 g'],
    ['0048000002488', 'tuna', 198, '7 oz'],
    ['0078742082752', 'tuna', 142, '5 oz'],
    ['0072250037129', 'wheatBread', 567, '20 oz'],
    ['0073416533400', 'jasmineRice', 227, '8 oz'],
    ['0894700010434', 'greekYogurt', 907, '907 g'],
    ['8008343200059', 'spaghetti', 500, '500 g'],
    ['0078742249711', 'mixedVeg', 567, '20 oz'],
    ['0051500240946', 'peanutButter', undefined, undefined]    // "48unknown": no size to read
  ];
  it.each(cases)('%s is %s, %s base units', (code, ingredientId, base, shown) => {
    const p = scan(code);
    const ing = guessIngredient(p, index);
    expect(ing?.id).toBe(ingredientId);
    const q = packageQtyBase(p, ing!);
    if (base === undefined) expect(q).toBeUndefined(); else expect(q).toBeCloseTo(base, 0);
    const a = packageAmount(p, ing!, unitsFor(ing!));
    expect(a ? `${a.qty} ${a.unit}` : undefined).toBe(shown);
  });

  it('reads what a product contains and what it may contain', () => {
    expect(scan('0072250037129')).toMatchObject({ brand: "Nature's Own", allergens: ['wheat', 'soy'], traces: ['sesame'] });
    expect(scan('0096619555505')).toMatchObject({ allergens: ['peanut'], traces: ['treeNut', 'soy'] });
    expect(scan('0048000002488').allergens).toEqual(['fish', 'soy']);
  });

  it('notices allergens the catalog ingredient doesn’t have', () => {
    const p = scan('0048000002488');
    const tuna = byId.get('tuna')!;
    expect(p.allergens.filter((a) => !tuna.allergens.includes(a))).toEqual(['soy']);
  });

  it('reads printed sizes', () => {
    expect(readSize('20 oz (567 g)')).toEqual({ qty: 20, unit: 'oz' });
    expect(readSize('52 fl oz')).toEqual({ qty: 52, unit: 'fl oz' });
    expect(readSize('1 gallon')).toEqual({ qty: 1, unit: 'gallon' });
    expect(readSize('12 pcs')).toEqual({ qty: 12, unit: 'count' });
    expect(readSize('36 eggs (36 oz)')).toEqual({ qty: 36, unit: 'count' });
    expect(readSize('1,5 l')).toEqual({ qty: 1.5, unit: 'l' });
    expect(readSize('48unknown')).toBeUndefined();
    expect(readSize(undefined)).toBeUndefined();
  });

  it('skips a record with no name', () => {
    expect(readOffRecord({ code: '1', quantity: '1 lb' })).toBeUndefined();
  });
});
