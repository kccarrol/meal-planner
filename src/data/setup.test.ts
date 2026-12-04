// First-run setup: answers become settings, a store and a starting pantry.
import { describe, expect, it } from 'vitest';
import { completeSetup, DEFAULT_ANSWERS, HAVE_GROUPS, lotsFromHave, settingsFromAnswers } from './setup';
import { byId, catalog, seededDb } from './testDb';

const TODAY = '2026-12-05';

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
    const d = await seededDb();
    await completeSetup(d, { ...DEFAULT_ANSWERS, storeName: ' Aldi ', have: ['rice', 'salt', 'egg'] }, TODAY);
    expect((await d.settings.get('settings'))!.value.setupCompletedAt).toBe(TODAY);
    expect(await d.stores.toArray()).toEqual([{ id: 'store1', name: 'Aldi', sortOrder: 0 }]);
    expect(await d.inventoryLots.count()).toBe(3);
  });
});
