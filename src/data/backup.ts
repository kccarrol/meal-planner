// Backup and restore (NFR-4): one JSON file holding every table. Restore replaces everything after a confirm step.
import type { ISODate } from './schema';
import { daysBetween } from '../domain/dates';
import { SCHEMA_VERSION, type MealPlannerDB } from './db';

export const BACKUP_APP = 'meal-planner';
export const BACKUP_FORMAT = 1;
export const BACKUP_REMIND_DAYS = 7;

export interface Backup {
  app: typeof BACKUP_APP;
  format: number;
  schemaVersion: number;
  exportedAt: string;                    // ISO timestamp
  counts: Record<string, number>;
  tables: Record<string, unknown[]>;
}

export async function exportBackup(db: MealPlannerDB, now: Date = new Date()): Promise<Backup> {
  const tables: Record<string, unknown[]> = {};
  await db.transaction('r', db.tables, async () => {
    for (const t of db.tables) tables[t.name] = await t.toArray();
  });
  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  return { app: BACKUP_APP, format: BACKUP_FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), counts, tables };
}

export const backupFileName = (today: ISODate) => `meal-planner-backup-${today}.json`;

export class BackupError extends Error {}

/** Check a file before anything is replaced. Messages are written for the person restoring. */
export function parseBackup(text: string, db: MealPlannerDB): Backup {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new BackupError('This file isn’t a backup: it can’t be read as JSON.'); }
  const b = data as Partial<Backup>;
  if (!b || typeof b !== 'object' || b.app !== BACKUP_APP || typeof b.tables !== 'object' || !b.tables) {
    throw new BackupError('This file isn’t a Meal Planner backup.');
  }
  if ((b.schemaVersion ?? Infinity) > SCHEMA_VERSION) {
    throw new BackupError('This backup is from a newer version of the app. Update the app, then try again.');
  }
  const known = new Set(db.tables.map((t) => t.name));
  for (const [name, rows] of Object.entries(b.tables)) {
    if (!known.has(name)) throw new BackupError(`This backup has an unknown part ("${name}").`);
    if (!Array.isArray(rows)) throw new BackupError(`Part "${name}" of this backup is damaged.`);
  }
  return b as Backup;
}

/** Replace every table with the backup's rows, all or nothing. */
export async function restoreBackup(db: MealPlannerDB, b: Backup): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) {
      await t.clear();
      const rows = b.tables[t.name];
      if (rows?.length) await t.bulkAdd(rows as never[]);
    }
  });
}

/** Remember when the last backup was made (shown in Settings; drives the reminder). */
export async function markBackedUp(db: MealPlannerDB, today: ISODate): Promise<void> {
  const row = await db.settings.get('settings');
  if (row) await db.settings.put({ key: 'settings', value: { ...row.value, lastBackupAt: today } });
}

/** True when there is something worth saving and the last backup is more than 7 days old (or never made). */
export function backupDue(lastBackupAt: ISODate | undefined, setupDone: boolean, today: ISODate, setupAt?: ISODate): boolean {
  if (!setupDone) return false;
  const since = lastBackupAt ?? setupAt;
  return since === undefined ? true : daysBetween(since, today) > BACKUP_REMIND_DAYS;
}
