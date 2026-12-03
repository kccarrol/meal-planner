import { afterEach, describe, expect, it } from 'vitest';
import type { Catalog } from '../catalog/build';
import catalogJson from '../catalog/catalog.json';
import type { Library } from '../catalog/library';
import libraryJson from '../catalog/starter-library.json';
import { backupDue, BackupError, exportBackup, markBackedUp, parseBackup, restoreBackup } from './backup';
import { MealPlannerDB } from './db';
import {
  addLot, defaultLocation, formatQty, lotValueCents, pantryCheckRows, pantryRows, qtyToBase, unitsFor, updateLot, useByText
} from './inventory';
import type { Ingredient } from './schema';
import { seedDatabase, type SeedData } from './seed';
import { completeSetup, DEFAULT_ANSWERS, HAVE_GROUPS, lotsFromHave, settingsFromAnswers } from './setup';

const catalog = catalogJson as unknown as Catalog;
const library = libraryJson as unknown as Library;
const seed: SeedData = { catalog, library };
const byId = new Map<string, Ingredient>(catalog.ingredients.map((i) => [i.id, i]));
const ing = (id: string) => byId.get(id)!;
const TODAY = '2026-12-05';

let n = 0;
const opened: MealPlannerDB[] = [];
const fresh = () => { const d = new MealPlannerDB(`m3-${Date.now()}-${n++}`); opened.push(d); return d; };
afterEach(async () => { for (const d of opened.splice(0)) await d.delete(); });
const seeded = async () => { const d = fresh(); await seedDatabase(d, async () => seed, { catalog: 1, library: 1 }); return d; };

describe('seeding the catalog and starter library', () => {
  it('loads everything on first run, then does nothing', async () => {
    const d = fresh();
    expect(await seedDatabase(d, async () => seed, { catalog: 1, library: 1 })).toEqual({ catalog: true, library: true });
    expect(await d.ingredients.count()).toBe(catalog.ingredients.length);
    expect(await d.recipes.count()).toBe(63);
    expect(await d.recipeIngredients.count()).toBe(library.recipeIngredients.length);
    expect(await seedDatabase(d, async () => { throw new Error('should not load'); }, { catalog: 1, library: 1 })).toEqual({ catalog: false, library: false });
  });

  it('a catalog update keeps ingredients the user edited and prices they entered', async () => {
    const d = await seeded();
    await d.ingredients.update('rice', { name: 'our rice', userEdited: true });
    await d.prices.update('rice#1', { priceCents: 199, source: 'receipt' });
    await d.meta.update('meta', { catalogVersion: 0 });
    await seedDatabase(d, async () => seed, { catalog: 1, library: 1 });
    expect((await d.ingredients.get('rice'))!.name).toBe('our rice');
    expect((await d.prices.get('rice#1'))!.priceCents).toBe(199);
    expect((await d.ingredients.get('oats'))!.name).toBe('rolled oats');
  });
});

describe('inventory', () => {
  it('estimates expiry from shelf life and location, and marks it estimated', async () => {
    const d = await seeded();
    const lot = await addLot(d, { ingredient: ing('spinach'), qtyBase: 142, location: 'fridge', addedAt: TODAY });
    expect(lot).toMatchObject({ expiresAt: '2026-12-10', expiryEstimated: true, frozen: false });
    await updateLot(d, lot.id, { expiresAt: '2026-12-08' });
    expect(await d.inventoryLots.get(lot.id)).toMatchObject({ expiresAt: '2026-12-08', expiryEstimated: false });
  });

  it('keeps several lots of one food, but one have/low/out row per staple', async () => {
    const d = await seeded();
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

describe('first-run setup', () => {
  it('turns answers into settings for this household', () => {
    const s = settingsFromAnswers({
      ...DEFAULT_ANSWERS, adults: [{ breastfeeding: true }, { breastfeeding: false }],
      kids: [{ ageYears: 2, includeInPlans: true }, { ageYears: 0, includeInPlans: false }], daycareLunches: true, allergies: ['peanut']
    });
    expect(s.adults.map((a) => a.breastfeeding)).toEqual([true, false]);
    expect(s.kids).toHaveLength(2);
    expect(s.lunchSchedule.mon).toEqual([{ group: 'adults', mode: 'home' }, { group: 'kids', mode: 'daycare' }]);
    expect(s.lunchSchedule.sat).toEqual([{ group: 'all', mode: 'home' }]);
    expect(s.allergies).toEqual(['peanut']);
  });

  it('no daycare lunches when no planned-for child', () => {
    const s = settingsFromAnswers({ ...DEFAULT_ANSWERS, kids: [{ ageYears: 0, includeInPlans: false }], daycareLunches: true });
    expect(s.lunchSchedule.mon).toEqual([{ group: 'all', mode: 'home' }]);
  });

  it('every "what you have" chip is a real catalog item', () => {
    for (const g of HAVE_GROUPS) for (const id of g.ids) expect(byId.has(id), id).toBe(true);
  });

  it('ticked items become lots: one small package, staples marked "have"', () => {
    const lots = lotsFromHave(['rice', 'salt', 'egg'], byId, catalog.packageSizes, TODAY);
    expect(lots.find((l) => l.ingredientId === 'rice')).toMatchObject({ qtyBase: 907, location: 'pantry' });
    expect(lots.find((l) => l.ingredientId === 'salt')).toMatchObject({ status: 'have', location: 'spice' });
    expect(lots.find((l) => l.ingredientId === 'egg')).toMatchObject({ qtyBase: 12, location: 'fridge' });
  });

  it('saves settings, the store and the pantry together', async () => {
    const d = await seeded();
    await completeSetup(d, { ...DEFAULT_ANSWERS, storeName: ' Aldi ', have: ['rice', 'salt', 'egg'] }, TODAY);
    expect((await d.settings.get('settings'))!.value.setupCompletedAt).toBe(TODAY);
    expect(await d.stores.toArray()).toEqual([{ id: 'store1', name: 'Aldi', sortOrder: 0 }]);
    expect(await d.inventoryLots.count()).toBe(3);
  });
});

describe('backup', () => {
  it('round-trips every table', async () => {
    const d = await seeded();
    await completeSetup(d, { ...DEFAULT_ANSWERS, have: ['rice', 'egg'] }, TODAY);
    const b = await exportBackup(d, new Date('2026-12-05T10:00:00Z'));
    const text = JSON.stringify(b);

    const other = fresh();
    await other.open();
    await other.inventoryLots.add({ id: 'stray', ingredientId: 'x', qtyBase: 1, location: 'pantry', addedAt: TODAY, expiresAt: TODAY, expiryEstimated: true, frozen: false });
    await restoreBackup(other, parseBackup(text, other));
    for (const t of d.tables) expect(await other.table(t.name).toArray(), t.name).toEqual(await t.toArray());
    expect(await other.inventoryLots.get('stray')).toBeUndefined();
  });

  it('refuses files that are not backups, with a plain message', async () => {
    const d = fresh();
    await d.open();
    expect(() => parseBackup('not json', d)).toThrow(BackupError);
    expect(() => parseBackup('{"app":"other"}', d)).toThrow(/isn’t a Meal Planner backup/);
    expect(() => parseBackup(JSON.stringify({ app: 'meal-planner', schemaVersion: 99, tables: {} }), d)).toThrow(/newer version/);
    expect(() => parseBackup(JSON.stringify({ app: 'meal-planner', schemaVersion: 1, tables: { nope: [] } }), d)).toThrow(/unknown part/);
  });

  it('a failed restore leaves the data as it was', async () => {
    const d = await seeded();
    await completeSetup(d, { ...DEFAULT_ANSWERS, have: ['rice'] }, TODAY);
    const before = await d.inventoryLots.count();
    const bad = { app: 'meal-planner', format: 1, schemaVersion: 1, exportedAt: '', counts: {}, tables: { inventoryLots: [{ id: 'a' }, { id: 'a' }] } } as never;
    await expect(restoreBackup(d, bad)).rejects.toThrow();
    expect(await d.inventoryLots.count()).toBe(before);
    expect(await d.ingredients.count()).toBe(catalog.ingredients.length);
  });

  it('records the backup date and reminds after 7 days', async () => {
    const d = await seeded();
    await completeSetup(d, DEFAULT_ANSWERS, TODAY);
    await markBackedUp(d, TODAY);
    expect((await d.settings.get('settings'))!.value.lastBackupAt).toBe(TODAY);
    expect(backupDue(TODAY, true, '2026-12-12')).toBe(false);
    expect(backupDue(TODAY, true, '2026-12-13')).toBe(true);
    expect(backupDue(undefined, true, '2026-12-08', TODAY)).toBe(false);
    expect(backupDue(undefined, true, '2026-12-13', TODAY)).toBe(true);
    expect(backupDue(undefined, false, '2027-01-01')).toBe(false);
  });
});
