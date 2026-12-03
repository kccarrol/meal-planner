import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ScreenHeader } from '../components/ScreenHeader';
import { db } from '../data/db';
import { getPersistenceState, type PersistenceState } from '../data/persistence';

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
      <p className="mt-6 text-xs leading-relaxed text-muted">
        Nutrition and child-safety rules follow general guidance and aren’t medical advice. Check with your pediatrician or doctor, and always read product labels for allergens.
      </p>
    </>
  );
}
