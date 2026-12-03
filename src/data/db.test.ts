import { afterEach, describe, expect, it } from 'vitest';
import { MealPlannerDB, SCHEMA_VERSION, ensureMeta } from './db';
import { DEXIE_SCHEMA_V1 } from './schema';
import { requestPersistentStorage } from './persistence';

let n = 0;
const fresh = () => new MealPlannerDB(`test-${Date.now()}-${n++}`);
const opened: MealPlannerDB[] = [];
afterEach(async () => { for (const d of opened.splice(0)) await d.delete(); });

describe('MealPlannerDB', () => {
  it('opens with every table from the v1 schema', async () => {
    const d = fresh(); opened.push(d);
    await d.open();
    expect(d.tables.map((t) => t.name).sort()).toEqual(Object.keys(DEXIE_SCHEMA_V1).sort());
    expect(d.verno).toBe(SCHEMA_VERSION);
  });

  it('creates meta once and keeps it on later calls', async () => {
    const d = fresh(); opened.push(d);
    const first = await ensureMeta(d);
    expect(first).toMatchObject({ schemaVersion: 1, catalogVersion: 0, starterLibraryVersion: 0 });
    await d.meta.update('meta', { catalogVersion: 3 });
    const second = await ensureMeta(d);
    expect(second.catalogVersion).toBe(3);
  });

  it('looks up prices by ingredient and store', async () => {
    const d = fresh(); opened.push(d);
    await d.prices.bulkAdd([
      { id: 'p1', ingredientId: 'rice', storeId: 's1', priceCents: 450, packageQtyBase: 2268, observedAt: '2026-12-05', source: 'manual' },
      { id: 'p2', ingredientId: 'rice', storeId: 's2', priceCents: 399, packageQtyBase: 2268, observedAt: '2026-12-05', source: 'manual' }
    ]);
    const hits = await d.prices.where('[ingredientId+storeId]').equals(['rice', 's2']).toArray();
    expect(hits.map((h) => h.priceCents)).toEqual([399]);
  });
});

describe('requestPersistentStorage', () => {
  it('reports unsupported when the API is missing', async () => {
    expect(await requestPersistentStorage(undefined)).toBe('unsupported');
  });
  it('asks for persistence when not yet granted', async () => {
    let asked = false;
    const storage = { persisted: async () => false, persist: async () => { asked = true; return true; } };
    expect(await requestPersistentStorage(storage)).toBe('persisted');
    expect(asked).toBe(true);
  });
});
