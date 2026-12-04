// Looking up scanned barcodes (M8): saved products, Open Food Facts (faked here), and what the label warns about.
import { describe, expect, it } from 'vitest';
import records from '../domain/barcode-fixtures/off-products.json';
import type { OffRecord } from '../domain/offProduct';
import { defaultSettings } from '../planner/defaults';
import { lookupBarcode, OFF_PRODUCT_URL, rememberProduct, scanWarnings } from './products';
import { byId, catalog, seededDb } from './testDb';

const ingredients = catalog.ingredients;
const off = (asked: string[] = []) => async (url: string) => {
  asked.push(url);
  const code = url.slice(OFF_PRODUCT_URL.length).split('.json')[0];
  const product = (records as OffRecord[]).find((r) => r.code === code);
  return product ? Response.json({ status: 1, product }) : Response.json({ status: 0 }, { status: 404 });
};

describe('looking up a barcode', () => {
  it('asks Open Food Facts for only the fields it needs, and guesses the ingredient', async () => {
    const d = await seededDb();
    const asked: string[] = [];
    const s = await lookupBarcode(d, '0078742351865', ingredients, { fetch: off(asked) });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/0078742351865\.json\?fields=code,product_name,/);
    expect(s).toMatchObject({ source: 'online', name: 'Whole Milk', brand: 'Great Value', size: { qty: 1, unit: 'gallon' } });
    expect(s.ingredient?.id).toBe('wholeMilk');
  });

  it('remembers what was confirmed, and then needs no network', async () => {
    const d = await seededDb();
    const first = await lookupBarcode(d, '0078742082752', ingredients, { fetch: off() });
    await rememberProduct(d, first, byId.get('tuna')!, { qty: 5, unit: 'oz' }, 142);
    const again = await lookupBarcode(d, '0078742082752', ingredients, { fetch: async () => { throw new Error('offline'); } });
    expect(again).toMatchObject({ source: 'saved', name: 'Chunk Light Tuna in Water', packageQtyBase: 142, size: { qty: 5, unit: 'oz' }, allergens: ['fish'] });
    expect(again.ingredient?.id).toBe('tuna');
  });

  it('says when nobody knows the product, and when it couldn’t ask', async () => {
    const d = await seededDb();
    expect((await lookupBarcode(d, '0000000000000', ingredients, { fetch: off() })).source).toBe('unknown');
    expect((await lookupBarcode(d, '0000000000000', ingredients, { fetch: async () => { throw new TypeError('Failed to fetch'); } })).source).toBe('offline');
    expect((await lookupBarcode(d, '0000000000000', ingredients, { fetch: async () => new Response('busy', { status: 503 }) })).source).toBe('offline');
  });

  it('tries the code as scanned when the full form isn’t known', async () => {
    const d = await seededDb();
    const asked: string[] = [];
    const s = await lookupBarcode(d, '0000000000017', ingredients, { fetch: off(asked), alsoTry: '0039400018803' });
    expect(asked).toHaveLength(2);
    expect(s.ingredient?.id).toBe('blackBeans');
  });
});

describe('label warnings', () => {
  const settings = defaultSettings();   // daycare lunches on weekdays, no allergies
  const pb = { allergens: ['peanut' as const], traces: ['treeNut' as const] };

  it('warns about nuts when there’s a daycare lunch, unless the food is nuts anyway', () => {
    const bread = { allergens: ['wheat' as const], traces: ['treeNut' as const] };
    expect(scanWarnings(bread, byId.get('wheatBread'), settings).map((w) => w.title)).toEqual(['May contain tree nuts']);
    expect(scanWarnings(pb, byId.get('peanutButter'), settings)).toEqual([]);
  });

  it('puts a household allergy first', () => {
    const s = { ...settings, allergies: ['soy' as const] };
    const w = scanWarnings({ allergens: ['fish', 'soy'], traces: [] }, byId.get('tuna'), s);
    expect(w.map((x) => x.title)).toEqual(['Contains soy']);
    expect(w[0]!.tone).toBe('orange');
  });

  it('mentions allergens the food list doesn’t expect', () => {
    const w = scanWarnings({ allergens: ['fish', 'soy'], traces: [] }, byId.get('tuna'), settings);
    expect(w).toEqual([expect.objectContaining({ tone: 'info', title: 'Also contains soy' })]);
  });
});
