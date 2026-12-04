// The pantry: lots, units, values, and the soonest-to-expire list.
import { describe, expect, it } from 'vitest';
import {
  addLot, defaultLocation, formatQty, lotValueCents, pantryCheckRows, pantryRows, qtyToBase, unitsFor, updateLot, useByText
} from './inventory';
import { byId, catalog, seededDb } from './testDb';

const ing = (id: string) => byId.get(id)!;
const TODAY = '2026-12-05';

describe('inventory', () => {
  it('estimates expiry from shelf life and location, and marks it estimated', async () => {
    const d = await seededDb();
    const lot = await addLot(d, { ingredient: ing('spinach'), qtyBase: 142, location: 'fridge', addedAt: TODAY });
    expect(lot).toMatchObject({ expiresAt: '2026-12-10', expiryEstimated: true, frozen: false });
    await updateLot(d, lot.id, { expiresAt: '2026-12-08' });
    expect(await d.inventoryLots.get(lot.id)).toMatchObject({ expiresAt: '2026-12-08', expiryEstimated: false });
  });

  it('keeps several lots of one food, but one have/low/out row per staple', async () => {
    const d = await seededDb();
    await addLot(d, { ingredient: ing('egg'), qtyBase: 12, location: 'fridge', addedAt: '2026-11-28' });
    await addLot(d, { ingredient: ing('egg'), qtyBase: 12, location: 'fridge', addedAt: TODAY });
    await addLot(d, { ingredient: ing('salt'), qtyBase: 737, location: 'spice', addedAt: TODAY });
    await addLot(d, { ingredient: ing('salt'), qtyBase: 0, location: 'spice', addedAt: TODAY, status: 'low' });
    expect(await d.inventoryLots.where('ingredientId').equals('egg').count()).toBe(2);
    const salt = await d.inventoryLots.where('ingredientId').equals('salt').toArray();
    expect(salt).toHaveLength(1);
    expect(salt[0]).toMatchObject({ status: 'low', qtyBase: 0 });
  });

  it('picks sensible default places', () => {
    expect(defaultLocation(ing('frozenBerries'))).toBe('freezer');
    expect(defaultLocation(ing('cumin'))).toBe('spice');
    expect(defaultLocation(ing('wholeMilk'))).toBe('fridge');
    expect(defaultLocation(ing('onion'))).toBe('pantry');
    expect(defaultLocation(ing('avocado'))).toBe('fridge');
    expect(defaultLocation(ing('chickenThighs'))).toBe('fridge');
  });

  it('offers convertible units and shows kitchen amounts', () => {
    expect(unitsFor(ing('rice'))).toEqual(expect.arrayContaining(['oz', 'lb', 'g', 'cup']));
    expect(unitsFor(ing('egg'))[0]).toBe('count');
    expect(qtyToBase(2, 'cup', ing('rice'))).toBe(370);
    expect(qtyToBase(1, 'gallon', ing('wholeMilk'))).toBeCloseTo(3785.4, 0);
    expect(formatQty(907, ing('rice'))).toBe('2 lb');
    expect(formatQty(142, ing('spinach'))).toBe('5 oz');
    expect(formatQty(3785, ing('wholeMilk'))).toBe('1 gal');
    expect(formatQty(12, ing('egg'))).toBe('12');
  });

  it('values food at the cheapest known price', () => {
    const lot = { id: 'x', ingredientId: 'rice', qtyBase: 907, location: 'pantry' as const, addedAt: TODAY, expiresAt: '2027-12-01', expiryEstimated: true, frozen: false };
    expect(lotValueCents(lot, ing('rice'), catalog.prices)).toBeCloseTo(907 * 999 / 4536, 1);
  });

  it('lists soonest-to-expire first and builds the weekly check', () => {
    const lot = (ingredientId: string, expiresAt: string, extra = {}) => ({
      id: ingredientId, ingredientId, qtyBase: 100, location: 'fridge' as const, addedAt: '2026-11-20', expiresAt, expiryEstimated: true, frozen: false, ...extra
    });
    const rows = pantryRows([
      lot('rice', '2027-06-01', { location: 'pantry' }), lot('spinach', '2026-12-07'), lot('ricotta', '2026-12-04'),
      lot('salt', '2028-01-01', { status: 'low', qtyBase: 0 }), lot('cumin', '2028-01-01', { status: 'have', qtyBase: 0 }),
      lot('carrot', '2026-12-20')
    ], byId, TODAY);
    expect(rows.map((r) => r.ingredient.id)).toEqual(['ricotta', 'spinach', 'carrot', 'rice', 'cumin', 'salt']);
    expect(rows[0]!.badge).toEqual({ kind: 'expired', text: 'Expired' });
    expect(rows[1]!.badge).toEqual({ kind: 'soon', text: 'Use by Mon' });
    expect(pantryCheckRows(rows, TODAY).map((r) => r.ingredient.id)).toEqual(['ricotta', 'spinach', 'carrot', 'salt']);
    expect(useByText('2026-12-06', TODAY)).toBe('Use by tomorrow');
  });
});
