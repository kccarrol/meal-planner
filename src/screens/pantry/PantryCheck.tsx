// Weekly pantry check (INV-10, DESIGN §4): one item per card; Keep / Adjust / Gone; "2 of 5".
import { useState } from 'react';
import { Button, Card } from '../../components/ui';
import { db } from '../../data/db';
import { removeLot, type PantryRow } from '../../data/inventory';
import { LOCATION_LABEL } from '../../data/inventory';
import { LotSheet, StatusControl } from './LotSheet';

export function PantryCheck({ rows, onDone }: { rows: PantryRow[]; onDone: () => void }) {
  // Freeze the list when the check starts, so cards don't jump as items change.
  const [items] = useState(rows);
  const [i, setI] = useState(0);
  const [editing, setEditing] = useState<PantryRow | null>(null);
  const row = items[i];
  const next = () => (i + 1 >= items.length ? onDone() : setI(i + 1));

  if (!row) {
    return (
      <Card className="p-5">
        <h2 className="m-0 font-display text-lg font-semibold">All checked</h2>
        <Button variant="primary" block className="mt-4" onClick={onDone}>Back to pantry</Button>
      </Card>
    );
  }
  const status = row.ingredient.trackMode === 'status';
  return (
    <section aria-label="Pantry check" className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <span className="text-[15px] font-semibold" aria-live="polite">{i + 1} of {items.length}</span>
        <Button variant="quiet" onClick={onDone}>Stop</Button>
      </div>
      <Card className="flex flex-col gap-2 p-5">
        <span className="font-display text-[22px] font-semibold">{row.ingredient.name}</span>
        <span className="text-[15px] text-muted">
          {status ? `Marked ${row.lot.status ?? 'have'}` : `${row.amount} · ${LOCATION_LABEL[row.lot.location]}`}
          {row.badge && <> · <span className="font-semibold text-orange-ink">{row.badge.text}</span></>}
        </span>
        <span className="text-[14px]">{status ? 'Still low, or did you restock?' : 'Is it still there and still good?'}</span>
        {status && <div className="mt-1"><StatusControl lot={row.lot} label={`${row.ingredient.name}: have, low or out`} /></div>}
      </Card>
      <div className="grid grid-cols-3 gap-2">
        <Button className="h-[50px]" onClick={next}>Keep</Button>
        {!status ? <Button className="h-[50px]" onClick={() => setEditing(row)}>Adjust</Button> : <span />}
        <Button variant="danger" className="h-[50px]" onClick={() => void removeLot(db, row.lot.id).then(next)}>Gone</Button>
      </div>
      <LotSheet row={editing} onClose={() => { setEditing(null); next(); }} />
    </section>
  );
}
