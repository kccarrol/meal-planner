// Pantry (DESIGN §4): count and value; weekly check banner; search; place filter; expiry badges; have/low/out for staples.
// The list is grouped by place (fridge, freezer, cupboard, spices), then by kind of food; places fold, and stay folded.
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useMemo, useState } from 'react';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { Banner, Button, Card, SectionTitle, SegmentedControl, TextField } from '../components/ui';
import { db } from '../data/db';
import { todayISO, useIngredients, useSettings } from '../data/hooks';
import { LOCATION_LABEL, LOCATIONS, lotValueCents, pantryCheckRows, pantryRows, type PantryRow } from '../data/inventory';
import type { Location } from '../data/schema';
import { normalizeName } from '../domain/match';
import { groupPantry, type PantrySection } from '../domain/pantryGroups';
import { AddItemSheet } from './pantry/AddItemSheet';
import { LotSheet, StatusControl } from './pantry/LotSheet';
import { PantryCheck } from './pantry/PantryCheck';

type Filter = 'all' | Location;

const FOLDED_KEY = 'mealPlanner.pantry.folded';

/** Which places are folded, remembered on this device. */
function useFolded(): [Set<Location>, (l: Location) => void] {
  const [folded, setFolded] = useState<Set<Location>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]') as Location[]); } catch { return new Set(); }
  });
  const toggle = useCallback((l: Location) => setFolded((prev) => {
    const next = new Set(prev);
    if (next.has(l)) next.delete(l); else next.add(l);
    try { localStorage.setItem(FOLDED_KEY, JSON.stringify([...next])); } catch { /* private mode: fold for this visit only */ }
    return next;
  }), []);
  return [folded, toggle];
}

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
  const sections = useMemo(() => groupPantry(shown, LOCATIONS), [shown]);
  const [folded, toggleFold] = useFolded();
  // Searching or picking one place opens what matches, whatever was folded.
  const forceOpen = q !== '' || filter !== 'all';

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
          {sections.map((sec) => (
            <PlaceSection key={sec.location} section={sec} open={forceOpen || !folded.has(sec.location)}
              onToggle={forceOpen ? undefined : () => toggleFold(sec.location)} onEdit={setEditing} />
          ))}
          {shown.length === 0 && <p className="text-[14px] text-muted">Nothing matches.</p>}
        </div>
      )}
      {ings && <AddItemSheet open={adding} onClose={() => setAdding(false)} ingredients={ings.list} />}
      <LotSheet row={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function PlaceSection({ section, open, onToggle, onEdit }: {
  section: PantrySection<PantryRow>; open: boolean; onToggle?: () => void; onEdit: (r: PantryRow) => void;
}) {
  const id = `pantry-${section.location}`;
  const label = LOCATION_LABEL[section.location];
  const expiring = section.rows.filter((r) => r.badge).length;
  const low = section.rows.filter((r) => r.lot.status === 'low' || r.lot.status === 'out').length;
  const notes = [expiring > 0 && `${expiring} expiring`, low > 0 && `${low} low`].filter(Boolean).join(' · ');
  const showGroupTitles = section.groups.length > 1;
  return (
    <section aria-labelledby={`${id}-title`} data-testid={id} className="mt-2 flex flex-col gap-2">
      <h2 id={`${id}-title`} className="m-0">
        <button type="button" aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle} disabled={!onToggle}
          className="flex min-h-11 w-full items-center gap-2 bg-transparent px-0.5 text-left text-ink disabled:cursor-default disabled:opacity-100">
          <svg aria-hidden viewBox="0 0 16 16" className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`}>
            <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="text-[17px] font-bold">{label}</span>
          <span className="text-[14px] text-muted">{section.rows.length}</span>
          {notes && <span className="ml-auto text-[13px] font-semibold text-orange-ink">{notes}</span>}
        </button>
      </h2>
      {open && (
        <div id={`${id}-body`} className="flex flex-col gap-2">
          {section.groups.map((g) => (
            <div key={g.group} className="flex flex-col gap-1.5">
              {showGroupTitles && <SectionTitle className="mb-0 mt-1 pl-0.5">{g.label}</SectionTitle>}
              <Card className="divide-y divide-line-soft">
                {g.rows.map((r) => <PantryItem key={r.lot.id} row={r} onEdit={onEdit} />)}
              </Card>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function PantryItem({ row: r, onEdit }: { row: PantryRow; onEdit: (r: PantryRow) => void }) {
  if (r.ingredient.trackMode === 'status') {
    return (
      <div className="flex min-h-14 items-center justify-between gap-2 px-3.5 py-2">
        <button type="button" onClick={() => onEdit(r)} className="bg-transparent p-0 text-left text-[15px] font-semibold text-ink">{r.ingredient.name}</button>
        <StatusControl lot={r.lot} label={`${r.ingredient.name}: have, low or out`} />
      </div>
    );
  }
  return (
    <button type="button" onClick={() => onEdit(r)}
      className="flex min-h-14 w-full items-center justify-between gap-3 bg-transparent px-3.5 py-2.5 text-left text-ink">
      <span className="flex flex-col">
        <span className="text-[15px] font-semibold">{r.ingredient.name}</span>
        <span className="text-[13px] text-muted">{r.amount}{r.lot.expiryEstimated ? '' : ' · your date'}</span>
      </span>
      {r.badge && (
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${r.badge.kind === 'expired' ? 'bg-orange text-white' : 'bg-orange-tint text-orange-ink'}`}>
          {r.badge.text}
        </span>
      )}
    </button>
  );
}
