// Add item sheet (DESIGN §4): find the food (by name, or by scanning its barcode) → amount + unit → place → expiry
// (prefilled, marked estimated). A scanned product fills in the package size and shows what its label warns about.
import { useMemo, useState } from 'react';
import { Banner, BottomSheet, Button, SegmentedControl, TextField } from '../../components/ui';
import { db } from '../../data/db';
import { searchIngredients, todayISO, useSettings } from '../../data/hooks';
import { addLot, defaultLocation, LOCATION_LABEL, LOCATIONS, qtyToBase, unitsFor } from '../../data/inventory';
import { rememberProduct, scanAmount, scanWarnings, type Scan } from '../../data/products';
import type { Ingredient, Location } from '../../data/schema';
import { estimateExpiry } from '../../domain/shelfLife';
import { parseNumber } from '../../domain/parse';
import { ScanPanel } from './ScanPanel';

type Step = 'find' | 'scan' | 'details';

export function AddItemSheet({ open, onClose, ingredients }: { open: boolean; onClose: () => void; ingredients: Ingredient[] }) {
  const settings = useSettings();
  const [step, setStep] = useState<Step>('find');
  const [q, setQ] = useState('');
  const [scan, setScan] = useState<Scan | null>(null);
  const [ing, setIng] = useState<Ingredient | null>(null);
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState('count');
  const [packs, setPacks] = useState('1');
  const [location, setLocation] = useState<Location>('pantry');
  const [expiry, setExpiry] = useState<string | null>(null);   // null = use the estimate
  const today = todayISO();
  const hits = useMemo(() => (step === 'find' ? searchIngredients(q, ingredients, 8) : []), [q, step, ingredients]);
  const status = ing?.trackMode === 'status';
  const estimate = ing ? estimateExpiry(ing, location, today) : '';
  const qty = parseNumber(amount);
  const each = ing && qty !== undefined ? qtyToBase(qty, unit, ing) : undefined;
  const count = scan ? parseNumber(packs) : 1;
  const qtyBase = each !== undefined && count !== undefined ? each * count : undefined;
  const valid = !!ing && (status || (qtyBase !== undefined && qtyBase > 0));
  const warnings = scan ? scanWarnings(scan, ing ?? undefined, settings ?? undefined) : [];

  function pick(i: Ingredient, from: Scan | null = scan) {
    const units = unitsFor(i);
    const pack = from ? scanAmount(from, i, units) : undefined;
    setIng(i);
    setUnit(pack?.unit ?? units[0] ?? 'count');
    setAmount(pack ? String(pack.qty) : from ? '' : '1');
    setPacks('1');
    setLocation(defaultLocation(i));
    setExpiry(null);
    setStep('details');
  }
  function scanned(s: Scan) {
    setScan(s);
    if (s.ingredient) pick(s.ingredient, s);
    else { setQ(''); setStep('find'); }
  }
  function change() { setIng(null); setQ(''); setExpiry(null); setStep('find'); }
  function close() { change(); setScan(null); onClose(); }
  async function save() {
    if (!ing) return;
    await addLot(db, { ingredient: ing, qtyBase: qtyBase ?? 0, location, addedAt: today, ...(expiry ? { expiresAt: expiry } : {}), ...(scan ? { barcode: scan.barcode } : {}) });
    if (scan) await rememberProduct(db, scan, ing, qty !== undefined && !status ? { qty, unit } : undefined, each ?? 0);
    close();
  }

  return (
    <BottomSheet open={open} onClose={close} title="Add to pantry"
      footer={step === 'details' && <Button variant="primary" block disabled={!valid} onClick={() => void save()}>{ing ? `Add ${ing.name}` : 'Add'}</Button>}>
      {step === 'scan' ? (
        <ScanPanel ingredients={ingredients} onFound={scanned} onCancel={() => setStep('find')} />
      ) : step === 'find' ? (
        <>
          {scan ? <ProductCard scan={scan} /> : (
            <Button block className="mb-3" onClick={() => setStep('scan')}>Scan a barcode</Button>
          )}
          {scan && (
            <p className="m-0 mb-2 text-[14px] text-muted">
              {scan.source === 'offline' ? 'Couldn’t look it up without a connection. ' : !scan.name ? 'This barcode isn’t in Open Food Facts yet. ' : ''}
              What is it? Pick it once and it’s remembered for next time.
            </p>
          )}
          <TextField label="What is it?" placeholder="e.g. chicken thighs" autoFocus={!scan} value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0" aria-label="Matches">
            {hits.map((i) => (
              <li key={i.id}><Button className="w-full justify-start" onClick={() => pick(i)}>{i.name}</Button></li>
            ))}
          </ul>
          {q && hits.length === 0 && <p className="text-[13px] text-muted">No match. Try a simpler name, like “beans” or “cheese”.</p>}
        </>
      ) : ing && (
        <div className="flex flex-col gap-4">
          {scan && <ProductCard scan={scan} />}
          {warnings.map((w) => <Banner key={w.title} tone={w.tone} title={w.title}>{w.text}</Banner>)}
          <div className="flex items-center justify-between">
            <span className="text-[17px] font-semibold">{ing.name}</span>
            <Button variant="quiet" onClick={change}>Change</Button>
          </div>
          {status ? (
            <p className="m-0 text-[14px] text-muted">Tracked as have / low / out: no need to measure it.</p>
          ) : (
            <div className="flex items-end gap-2">
              <div className="w-28"><TextField label={scan ? 'Each package' : 'Amount'} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
              <label className="flex flex-1 flex-col gap-1 text-[13px] font-semibold text-muted">
                Unit
                <select value={unit} onChange={(e) => setUnit(e.target.value)} className="min-h-11 rounded-2xl border border-control bg-surface px-2 text-[16px] font-normal text-ink">
                  {unitsFor(ing).map((u) => <option key={u} value={u}>{u === 'count' ? 'item(s)' : u}</option>)}
                </select>
              </label>
              {scan && <div className="w-20"><TextField label="How many" inputMode="numeric" value={packs} onChange={(e) => setPacks(e.target.value)} /></div>}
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

/** What was scanned: the product's name, brand and size, or just its number when nobody knows it. */
function ProductCard({ scan }: { scan: Scan }) {
  return (
    <div className="mb-1 flex flex-col gap-0.5 rounded-[14px] border border-line bg-surface px-4 py-3" data-testid="scanned-product">
      <span className="text-[15px] font-semibold">{scan.name ?? `Barcode ${scan.barcode}`}</span>
      <span className="text-[13px] text-muted">
        {[scan.brand, scan.quantityText, scan.source === 'saved' ? 'added before' : scan.source === 'online' ? 'from Open Food Facts' : undefined].filter(Boolean).join(' · ')}
      </span>
    </div>
  );
}
