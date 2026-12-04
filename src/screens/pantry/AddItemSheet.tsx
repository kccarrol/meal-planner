// Add item sheet (DESIGN §4): ingredient autocomplete → amount + unit → place → expiry (prefilled, marked estimated).
import { useMemo, useState } from 'react';
import { BottomSheet, Button, SegmentedControl, TextField } from '../../components/ui';
import { db } from '../../data/db';
import { searchIngredients, todayISO } from '../../data/hooks';
import { addLot, defaultLocation, LOCATION_LABEL, LOCATIONS, qtyToBase, unitsFor } from '../../data/inventory';
import type { Ingredient, Location } from '../../data/schema';
import { estimateExpiry } from '../../domain/shelfLife';
import { parseNumber } from '../../domain/parse';

export function AddItemSheet({ open, onClose, ingredients }: { open: boolean; onClose: () => void; ingredients: Ingredient[] }) {
  const [q, setQ] = useState('');
  const [ing, setIng] = useState<Ingredient | null>(null);
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState('count');
  const [location, setLocation] = useState<Location>('pantry');
  const [expiry, setExpiry] = useState<string | null>(null);   // null = use the estimate
  const today = todayISO();
  const hits = useMemo(() => (ing ? [] : searchIngredients(q, ingredients, 8)), [q, ing, ingredients]);
  const status = ing?.trackMode === 'status';
  const estimate = ing ? estimateExpiry(ing, location, today) : '';
  const qty = parseNumber(amount);
  const qtyBase = ing && qty !== undefined ? qtyToBase(qty, unit, ing) : undefined;
  const valid = !!ing && (status || (qtyBase !== undefined && qtyBase > 0));

  function pick(i: Ingredient) {
    setIng(i);
    const units = unitsFor(i);
    setUnit(units[0] ?? 'count');
    setAmount('1');
    setLocation(defaultLocation(i));
    setExpiry(null);
  }
  function reset() { setQ(''); setIng(null); setExpiry(null); }
  function close() { reset(); onClose(); }
  async function save() {
    if (!ing) return;
    await addLot(db, { ingredient: ing, qtyBase: qtyBase ?? 0, location, addedAt: today, ...(expiry ? { expiresAt: expiry } : {}) });
    close();
  }

  return (
    <BottomSheet open={open} onClose={close} title="Add to pantry"
      footer={<Button variant="primary" block disabled={!valid} onClick={() => void save()}>{ing ? `Add ${ing.name}` : 'Add'}</Button>}>
      {!ing ? (
        <>
          <TextField label="What is it?" placeholder="e.g. chicken thighs" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0" aria-label="Matches">
            {hits.map((i) => (
              <li key={i.id}><Button className="w-full justify-start" onClick={() => pick(i)}>{i.name}</Button></li>
            ))}
          </ul>
          {q && hits.length === 0 && <p className="text-[13px] text-muted">No match. Try a simpler name, like “beans” or “cheese”.</p>}
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="text-[17px] font-semibold">{ing.name}</span>
            <Button variant="quiet" onClick={reset}>Change</Button>
          </div>
          {status ? (
            <p className="m-0 text-[14px] text-muted">Tracked as have / low / out: no need to measure it.</p>
          ) : (
            <div className="flex items-end gap-2">
              <div className="w-28"><TextField label="Amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
              <label className="flex flex-1 flex-col gap-1 text-[13px] font-semibold text-muted">
                Unit
                <select value={unit} onChange={(e) => setUnit(e.target.value)} className="min-h-11 rounded-2xl border border-control bg-surface px-2 text-[16px] font-normal text-ink">
                  {unitsFor(ing).map((u) => <option key={u} value={u}>{u === 'count' ? 'item(s)' : u}</option>)}
                </select>
              </label>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-semibold text-muted">Where</span>
            <SegmentedControl label="Where" size="sm" value={location} onChange={(l) => { setLocation(l); setExpiry(null); }}
              options={LOCATIONS.map((l) => ({ value: l, label: LOCATION_LABEL[l] }))} />
          </div>
          {!status && (
            <TextField label="Use by" type="date" value={expiry ?? estimate} onChange={(e) => setExpiry(e.target.value || null)}
              hint={expiry ? 'Your date' : 'Estimated from how long it usually keeps there. Change it if the label says otherwise.'} />
          )}
        </div>
      )}
    </BottomSheet>
  );
}
