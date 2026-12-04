// Scan a barcode (M8): the camera, or the numbers typed in, then a lookup (saved products, then Open Food Facts).
import { useState } from 'react';
import { BarcodeScanner, type ScannedCode } from '../../components/BarcodeScanner';
import { Button, TextField } from '../../components/ui';
import { db } from '../../data/db';
import { lookupBarcode, type Scan } from '../../data/products';
import type { Ingredient } from '../../data/schema';
import { normalizeBarcode } from '../../domain/barcode';

export function ScanPanel({ ingredients, onFound, onCancel }: {
  ingredients: Ingredient[]; onFound: (s: Scan) => void; onCancel: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function look(c: ScannedCode) {
    setLooking(true);
    setProblem(null);
    onFound(await lookupBarcode(db, c.barcode, ingredients, { alsoTry: c.raw }));
  }
  function lookTyped() {
    const barcode = normalizeBarcode(typed);
    if (!barcode) { setProblem('That isn’t a barcode number. Check the digits under the bars.'); return; }
    void look({ barcode, raw: typed.replace(/\D/g, '') });
  }

  if (looking) return <p role="status" className="m-0 py-6 text-center text-[15px] text-muted">Looking it up…</p>;
  return (
    <div className="flex flex-col gap-3">
      <BarcodeScanner onCode={(c) => void look(c)} />
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); lookTyped(); }}>
        <div className="flex-1">
          <TextField label="Or type the barcode number" inputMode="numeric" autoComplete="off" value={typed}
            onChange={(e) => { setTyped(e.target.value); setProblem(null); }} />
        </div>
        <Button type="submit" disabled={!typed.trim()}>Look up</Button>
      </form>
      {problem && <p role="alert" className="m-0 text-[13px] text-orange-ink">{problem}</p>}
      <p className="m-0 text-[13px] text-muted">
        New products are looked up on Open Food Facts, a free product database: only the barcode number is sent. Products you’ve added before work offline.
      </p>
      <Button variant="quiet" onClick={onCancel}>Search by name instead</Button>
    </div>
  );
}
