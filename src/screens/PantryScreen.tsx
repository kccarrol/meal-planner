// Pantry (DESIGN §4): count and value; weekly check banner; search; place filter; expiry badges; have/low/out for staples.
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { Banner, Button, Card, SegmentedControl, TextField } from '../components/ui';
import { db } from '../data/db';
import { todayISO, useIngredients, useSettings } from '../data/hooks';
import { LOCATION_LABEL, LOCATIONS, lotValueCents, pantryCheckRows, pantryRows, type PantryRow } from '../data/inventory';
import type { Location } from '../data/schema';
import { normalizeName } from '../domain/match';
import { AddItemSheet } from './pantry/AddItemSheet';
import { LotSheet, StatusControl } from './pantry/LotSheet';
import { PantryCheck } from './pantry/PantryCheck';

type Filter = 'all' | Location;

export function PantryScreen() {
  const ings = useIngredients();
  const settings = useSettings();
  const lots = useLiveQuery(() => db.inventoryLots.toArray());
  const prices = useLiveQuery(() => db.prices.toArray());
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PantryRow | null>(null);
  const [checking, setChecking] = useState(false);
  const today = todayISO();
  const soon = settings?.expiringSoonDays ?? 3;

  const rows = useMemo(() => (lots && ings ? pantryRows(lots, ings.byId, today, soon) : []), [lots, ings, today, soon]);
  const checkRows = useMemo(() => pantryCheckRows(rows, today, soon), [rows, today, soon]);
  const value = useMemo(() => (prices ? rows.reduce((t, r) => t + lotValueCents(r.lot, r.ingredient, prices), 0) : 0), [rows, prices]);
  const shown = rows.filter((r) => (filter === 'all' || r.lot.location === filter)
    && (!q || normalizeName([r.ingredient.name, ...r.ingredient.aliases].join(' ')).includes(normalizeName(q))));
  const items = rows.filter((r) => r.ingredient.trackMode === 'quantity');
  const staples = shown.filter((r) => r.ingredient.trackMode === 'status');
  const food = shown.filter((r) => r.ingredient.trackMode === 'quantity');

  if (checking) {
    return (
      <>
        <ScreenHeader eyebrow="Pantry check" title="Still there?" />
        <PantryCheck rows={checkRows} onDone={() => setChecking(false)} />
      </>
    );
  }

  return (
    <>
      <ScreenHeader title="Pantry" action={<Button variant="primary" onClick={() => setAdding(true)}>+ Add</Button>} />
      {lots === undefined ? null : rows.length === 0 ? (
        <EmptyState title="Nothing here yet">Tap “Add” to put in what’s in your fridge, freezer and cupboards. Rough is fine: dates are estimated for you.</EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[15px]" data-testid="pantry-summary">
            <span className="font-semibold">{items.length} {items.length === 1 ? 'item' : 'items'}</span>
            <span className="text-muted"> · about ${Math.round(value / 100)} of food</span>
          </p>
          {checkRows.length > 0 && (
            <Banner tone="orange" title={`${checkRows.length} ${checkRows.length === 1 ? 'item' : 'items'} to check`}
              action={<Button onClick={() => setChecking(true)}>Check now</Button>}>
              Expiring soon or running low
            </Banner>
          )}
          <TextField label="Search your pantry" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="overflow-x-auto">
            <SegmentedControl label="Show" size="sm" value={filter} onChange={setFilter}
              options={[{ value: 'all', label: 'All' }, ...LOCATIONS.map((l) => ({ value: l, label: LOCATION_LABEL[l] }))]} />
          </div>
          {food.length > 0 && (
            <Card className="divide-y divide-line-soft">
              {food.map((r) => (
                <button key={r.lot.id} type="button" onClick={() => setEditing(r)}
                  className="flex min-h-14 w-full items-center justify-between gap-3 bg-transparent px-3.5 py-2.5 text-left text-ink">
                  <span className="flex flex-col">
                    <span className="text-[15px] font-semibold">{r.ingredient.name}</span>
                    <span className="text-[13px] text-muted">{r.amount} · {LOCATION_LABEL[r.lot.location]}{r.lot.expiryEstimated ? '' : ' · your date'}</span>
                  </span>
                  {r.badge && (
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${r.badge.kind === 'expired' ? 'bg-orange text-white' : 'bg-orange-tint text-orange-ink'}`}>
                      {r.badge.text}
                    </span>
                  )}
                </button>
              ))}
            </Card>
          )}
          {staples.length > 0 && (
            <>
              <h2 className="m-0 mt-2 text-xs font-bold uppercase tracking-[0.06em] text-muted">Staples & spices</h2>
              <Card className="divide-y divide-line-soft">
                {staples.map((r) => (
                  <div key={r.lot.id} className="flex min-h-14 items-center justify-between gap-2 px-3.5 py-2">
                    <button type="button" onClick={() => setEditing(r)} className="bg-transparent p-0 text-left text-[15px] font-semibold text-ink">{r.ingredient.name}</button>
                    <StatusControl lot={r.lot} label={`${r.ingredient.name}: have, low or out`} />
                  </div>
                ))}
              </Card>
            </>
          )}
          {shown.length === 0 && <p className="text-[14px] text-muted">Nothing matches.</p>}
        </div>
      )}
      {ings && <AddItemSheet open={adding} onClose={() => setAdding(false)} ingredients={ings.list} />}
      <LotSheet row={editing} onClose={() => setEditing(null)} />
    </>
  );
}
