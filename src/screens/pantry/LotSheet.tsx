// Edit one pantry item: amount, place, use-by date, or remove it.
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Banner, BottomSheet, Button, SegmentedControl, TextField } from '../../components/ui';
import { db } from '../../data/db';
import { useSettings } from '../../data/hooks';
import { scanWarnings } from '../../data/products';
import { LOCATION_LABEL, LOCATIONS, qtyToBase, removeLot, unitsFor, updateLot, type PantryRow } from '../../data/inventory';
import type { InventoryLot, Location } from '../../data/schema';
import { fromBase } from '../../domain/units';
import { parseNumber } from '../../domain/parse';

const STATUS: { value: NonNullable<InventoryLot['status']>; label: string; warn?: boolean }[] = [
  { value: 'have', label: 'Have' }, { value: 'low', label: 'Low', warn: true }, { value: 'out', label: 'Out', warn: true }
];

export function StatusControl({ lot, label }: { lot: InventoryLot; label: string }) {
  return <SegmentedControl label={label} size="sm" value={lot.status ?? 'have'} options={STATUS} onChange={(s) => void updateLot(db, lot.id, { status: s })} />;
}

/** Amount in the unit the item is easiest to read in (its first unit). */
function startUnit(row: PantryRow) {
  const unit = unitsFor(row.ingredient)[0] ?? 'count';
  const per = unit === 'count' ? 1 : qtyToBase(1, unit, row.ingredient) ?? 1;
  const v = unit === 'count' || row.ingredient.unitMap[unit] !== undefined ? row.lot.qtyBase / per : fromBase(row.lot.qtyBase, unit);
  return { unit, amount: String(Math.round(v * 100) / 100) };
}

export function LotSheet({ row, onClose }: { row: PantryRow | null; onClose: () => void }) {
  // A fresh editor per item, so its fields start from that item on the first render.
  return row ? <LotEditor key={row.lot.id} row={row} onClose={onClose} /> : null;
}

function LotEditor({ row, onClose }: { row: PantryRow; onClose: () => void }) {
  const [amount, setAmount] = useState(() => startUnit(row).amount);
  const [unit, setUnit] = useState(() => startUnit(row).unit);
  const [location, setLocation] = useState<Location>(row.lot.location);
  const [expiry, setExpiry] = useState(row.lot.expiresAt);
  const status = row.ingredient.trackMode === 'status';
  const n = parseNumber(amount);
  const qtyBase = n !== undefined ? qtyToBase(n, unit, row.ingredient) : undefined;
  const settings = useSettings();
  const product = useLiveQuery(async () => (row.lot.barcode ? db.products.get(row.lot.barcode) : undefined), [row.lot.barcode]);
  const warnings = product ? scanWarnings({ allergens: product.allergens ?? [], traces: product.allergenTraces }, row.ingredient, settings ?? undefined) : [];

  async function save() {
    await updateLot(db, row.lot.id, {
      ...(status ? {} : { qtyBase: qtyBase ?? row.lot.qtyBase }),
      location,
      ...(expiry !== row.lot.expiresAt ? { expiresAt: expiry } : {})
    });
    onClose();
  }

  return (
    <BottomSheet open onClose={onClose} title={row.ingredient.name}
      footer={
        <div className="flex gap-3">
          <Button variant="danger" className="h-[50px]" onClick={() => void removeLot(db, row.lot.id).then(onClose)}>Remove</Button>
          <Button variant="primary" block disabled={!status && !(qtyBase !== undefined && qtyBase > 0)} onClick={() => void save()}>Save</Button>
        </div>
      }>
      <div className="flex flex-col gap-4">
        {product && <p className="m-0 text-[13px] text-muted">{[product.brand, product.name].filter(Boolean).join(' ')}</p>}
        {warnings.map((w) => <Banner key={w.title} tone={w.tone} title={w.title}>{w.text}</Banner>)}
        {status ? <StatusControl lot={row.lot} label={`${row.ingredient.name}: have, low or out`} /> : (
          <div className="flex items-end gap-2">
            <div className="w-28"><TextField label="Amount left" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <label className="flex flex-1 flex-col gap-1 text-[13px] font-semibold text-muted">
              Unit
              <select value={unit} onChange={(e) => setUnit(e.target.value)} className="min-h-11 rounded-2xl border border-control bg-surface px-2 text-[16px] font-normal text-ink">
                {unitsFor(row.ingredient).map((u) => <option key={u} value={u}>{u === 'count' ? 'item(s)' : u}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <span className="text-[13px] font-semibold text-muted">Where</span>
          <SegmentedControl label="Where" size="sm" value={location} onChange={setLocation} options={LOCATIONS.map((l) => ({ value: l, label: LOCATION_LABEL[l] }))} />
        </div>
        {!status && (
          <TextField label="Use by" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)}
            hint={row.lot.expiryEstimated && expiry === row.lot.expiresAt ? 'Estimated' : undefined} />
        )}
      </div>
    </BottomSheet>
  );
}
