// Backup files: export, check, restore all-or-nothing, and the reminder.
import { describe, expect, it } from 'vitest';
import { backupDue, BackupError, exportBackup, markBackedUp, parseBackup, restoreBackup } from './backup';
import { completeSetup, DEFAULT_ANSWERS } from './setup';
import { catalog, freshDb, seededDb } from './testDb';

const TODAY = '2026-12-05';

describe('backup', () => {
  it('round-trips every table', async () => {
    const d = await seededDb();
    await completeSetup(d, { ...DEFAULT_ANSWERS, have: ['rice', 'egg'] }, TODAY);
    const b = await exportBackup(d, new Date('2026-12-05T10:00:00Z'));
    const text = JSON.stringify(b);

    const other = freshDb();
    await other.open();
    await other.inventoryLots.add({ id: 'stray', ingredientId: 'x', qtyBase: 1, location: 'pantry', addedAt: TODAY, expiresAt: TODAY, expiryEstimated: true, frozen: false });
    await restoreBackup(other, parseBackup(text, other));
    for (const t of d.tables) expect(await other.table(t.name).toArray(), t.name).toEqual(await t.toArray());
    expect(await other.inventoryLots.get('stray')).toBeUndefined();
  });

  it('refuses files that are not backups, with a plain message', async () => {
    const d = freshDb();
    await d.open();
    expect(() => parseBackup('not json', d)).toThrow(BackupError);
    expect(() => parseBackup('{"app":"other"}', d)).toThrow(/isn’t a Meal Planner backup/);
    expect(() => parseBackup(JSON.stringify({ app: 'meal-planner', schemaVersion: 99, tables: {} }), d)).toThrow(/newer version/);
    expect(() => parseBackup(JSON.stringify({ app: 'meal-planner', schemaVersion: 1, tables: { nope: [] } }), d)).toThrow(/unknown part/);
  });

  it('a failed restore leaves the data as it was', async () => {
    const d = await seededDb();
    await completeSetup(d, { ...DEFAULT_ANSWERS, have: ['rice'] }, TODAY);
    const before = await d.inventoryLots.count();
    const bad = { app: 'meal-planner', format: 1, schemaVersion: 1, exportedAt: '', counts: {}, tables: { inventoryLots: [{ id: 'a' }, { id: 'a' }] } } as never;
    await expect(restoreBackup(d, bad)).rejects.toThrow();
    expect(await d.inventoryLots.count()).toBe(before);
    expect(await d.ingredients.count()).toBe(catalog.ingredients.length);
  });

  it('records the backup date and reminds after 7 days', async () => {
    const d = await seededDb();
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
