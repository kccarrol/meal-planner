import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ScreenHeader } from '../components/ScreenHeader';
import { BottomSheet, Button } from '../components/ui';
import { db } from '../data/db';
import { backupFileName, BackupError, exportBackup, markBackedUp, parseBackup, restoreBackup, type Backup } from '../data/backup';
import { todayISO, useSettings } from '../data/hooks';
import { getPersistenceState, type PersistenceState } from '../data/persistence';
import { daysBetween } from '../domain/dates';

const persistenceText: Record<PersistenceState, string> = {
  persisted: 'Protected: the browser won’t clear your data.',
  'not-persisted': 'Not protected yet. Add the app to your home screen, and keep regular backups.',
  unsupported: 'This browser can’t protect storage. Keep regular backups.'
};

export function SettingsScreen() {
  const meta = useLiveQuery(() => db.meta.get('meta'));
  const [persistence, setPersistence] = useState<PersistenceState | null>(null);
  useEffect(() => { void getPersistenceState().then(setPersistence); }, []);

  return (
    <>
      <ScreenHeader title="Settings" />
      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-xs font-bold uppercase tracking-[0.06em] text-muted">Storage</h2>
        <div className="flex flex-col divide-y divide-line-soft rounded-[14px] border border-line bg-surface">
          <div className="flex flex-col gap-0.5 px-3.5 py-3">
            <span className="text-[15px] font-semibold">Data on this phone</span>
            <span data-testid="persistence" className="text-[13px] text-muted">{persistence ? persistenceText[persistence] : 'Checking…'}</span>
          </div>
          <div className="flex justify-between px-3.5 py-3 text-sm">
            <span>Database version</span>
            <span data-testid="schema-version" className="font-semibold">{meta ? meta.schemaVersion : '…'}</span>
          </div>
        </div>
      </section>
      <BackupSection />
      <p className="mt-6 text-xs leading-relaxed text-muted">
        Nutrition and child-safety rules follow general guidance and aren’t medical advice. Check with your pediatrician or doctor, and always read product labels for allergens.
      </p>
    </>
  );
}

function lastBackupText(last: string | undefined, today: string): string {
  if (!last) return 'No backup yet.';
  const d = daysBetween(last, today);
  return d <= 0 ? 'Last backup: today.' : d === 1 ? 'Last backup: yesterday.' : `Last backup: ${d} days ago.`;
}

function BackupSection() {
  const settings = useSettings();
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const today = todayISO();

  async function doExport() {
    const b = await exportBackup(db);
    const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = backupFileName(today);
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    await markBackedUp(db, today);
    setMessage('Backup saved to your downloads. Keep a copy somewhere safe, like cloud storage or email.');
  }
  async function pick(f: File | undefined) {
    if (!f) return;
    try { setPending(parseBackup(await f.text(), db)); setMessage(null); }
    catch (e) { setMessage(e instanceof BackupError ? e.message : 'That file couldn’t be read.'); }
    if (file.current) file.current.value = '';
  }
  async function confirmRestore() {
    if (!pending) return;
    try { await restoreBackup(db, pending); setMessage('Restored. Everything now matches the backup.'); }
    catch { setMessage('Restore failed, so nothing was changed.'); }
    setPending(null);
  }
  const when = pending ? new Date(pending.exportedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

  return (
    <section className="mt-6 flex flex-col gap-2">
      <h2 className="m-0 text-xs font-bold uppercase tracking-[0.06em] text-muted">Backup</h2>
      <div className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface px-3.5 py-3">
        <span data-testid="last-backup" className="text-[15px]">{settings === undefined ? '…' : lastBackupText(settings?.lastBackupAt, today)}</span>
        <span className="text-[13px] text-muted">Everything lives on this phone. A backup file lets you move to a new phone or recover if the browser clears its data.</span>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => void doExport()}>Save a backup</Button>
          <Button onClick={() => file.current?.click()}>Restore…</Button>
          <input ref={file} type="file" accept="application/json,.json" aria-label="Backup file" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        </div>
        {message && <p role="status" className="m-0 text-[13px] text-ink">{message}</p>}
      </div>
      <BottomSheet open={!!pending} onClose={() => setPending(null)} title="Restore this backup?"
        footer={<div className="flex gap-3"><Button className="h-[50px]" onClick={() => setPending(null)}>Cancel</Button>
          <Button variant="primary" block onClick={() => void confirmRestore()}>Replace everything</Button></div>}>
        <p className="mt-0 text-[15px]">Everything on this phone will be replaced with the backup from <strong>{when}</strong>
          {pending ? ` (${pending.counts['inventoryLots'] ?? 0} pantry items, ${pending.counts['recipes'] ?? 0} recipes)` : ''}.</p>
        <p className="text-[13px] text-muted">Changes made since that backup will be lost.</p>
      </BottomSheet>
    </section>
  );
}
