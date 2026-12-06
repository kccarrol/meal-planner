import { useState, type FormEvent } from 'react';
import { BottomSheet, Button, Card, Header, SectionTitle, TextField } from '../components/ui';
import { dayIndex } from '../dates';
import { db, newId, usePantry } from '../db';
import { parseLine } from '../ingredients';
import { estimateExpiry, pantryAmount } from '../kitchen';
import { SOON_DAYS } from '../planner';
import type { PantryItem } from '../types';

/** Days until the use-by date: negative once it's passed. */
const daysLeft = (item: PantryItem) => (item.expires ? -dayIndex(item.expires) : undefined);

function useBy(item: PantryItem): { text: string; soon: boolean } | null {
  const d = daysLeft(item);
  if (d === undefined) return null;
  if (d < 0) return { text: 'Past its use-by date', soon: true };
  if (d === 0) return { text: 'Use today', soon: true };
  if (d === 1) return { text: 'Use by tomorrow', soon: true };
  const when = new Date(`${item.expires}T00:00`);
  const date = when.toLocaleDateString(undefined, d < 7 ? { weekday: 'long' }
    : when.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  return { text: `Use by ${date}`, soon: d <= SOON_DAYS };
}

export function PantryScreen() {
  const pantry = usePantry();
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<PantryItem | null>(null);
  if (!pantry) return null;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const have = new Set(pantry.map((p) => p.name.toLowerCase()));
    // "rice, 2 lb chicken, milk" adds three things; an amount in front is kept.
    const items = text.split(',').map((s) => s.trim()).filter(Boolean).map((raw) => {
      const l = parseLine(raw);
      const name = l.qty !== undefined && l.name ? l.name : raw;
      const expires = estimateExpiry(name);
      return { id: newId(), name, ...(l.qty !== undefined && l.name ? { qty: l.qty, ...(l.unit ? { unit: l.unit } : {}) } : {}), ...(expires ? { expires } : {}) };
    }).filter((i) => !have.has(i.name.toLowerCase()));
    await db.pantry.bulkAdd(items);
    setText('');
  };

  const sorted = [...pantry].sort((a, b) => (a.expires ?? '9999').localeCompare(b.expires ?? '9999') || a.name.localeCompare(b.name));
  const soon = sorted.filter((i) => useBy(i)?.soon);
  const rest = sorted.filter((i) => !useBy(i)?.soon);

  const list = (items: PantryItem[]) => (
    <Card className="px-2">
      <ul className="m-0 list-none p-0">
        {items.map((p) => {
          const u = useBy(p);
          const amount = pantryAmount(p);
          return (
            <li key={p.id} className="border-t border-line-soft first:border-t-0">
              <button type="button" onClick={() => setEditing(p)} className="flex min-h-12 w-full items-center gap-2 border-0 bg-transparent px-2 py-2 text-left text-ink">
                <span className="flex flex-1 flex-col">
                  <span className="text-[15px] font-medium first-letter:uppercase">{p.name}{amount && <span className="font-normal text-muted"> · {amount}</span>}</span>
                  {u && <span className={`text-[12px] ${u.soon ? 'font-semibold text-orange-ink' : 'text-muted'}`}>{u.text}</span>}
                </span>
                <span aria-hidden className="text-muted">›</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );

  return (
    <>
      <Header title="Pantry" />
      <p className="m-0 mb-3 text-[15px] text-muted">What you have at home. The plan uses these first, starting with whatever goes off soonest, and leaves them off the shopping list.</p>
      <form onSubmit={(e) => void add(e)} className="mb-1 flex gap-2">
        <input aria-label="Add to pantry" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. rice, 2 lb chicken, milk"
          className="min-h-11 flex-1 rounded-2xl border border-control bg-surface px-4 text-[16px] text-ink placeholder:text-muted" />
        <Button type="submit" variant="primary">Add</Button>
      </form>
      <p className="m-0 mb-2 text-[12px] text-muted">Use-by dates are estimated; tap an item to change its amount or date.</p>
      {pantry.length === 0 && <p className="m-0 text-[15px] text-muted">Nothing here yet.</p>}
      {soon.length > 0 && <><SectionTitle>Use soon · {soon.length}</SectionTitle>{list(soon)}</>}
      {rest.length > 0 && <><SectionTitle>{soon.length ? 'Everything else' : 'In the pantry'} · {rest.length}</SectionTitle>{list(rest)}</>}
      <EditSheet item={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function EditSheet({ item, onClose }: { item: PantryItem | null; onClose: () => void }) {
  const [draft, setDraft] = useState<{ id?: string; name: string; amount: string; expires: string }>({ name: '', amount: '', expires: '' });
  if (item && draft.id !== item.id) setDraft({ id: item.id, name: item.name, amount: pantryAmount(item), expires: item.expires ?? '' });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!item) return;
    const l = parseLine(`${draft.amount.trim()} x`);
    const next: PantryItem = { id: item.id, name: draft.name.trim() || item.name };
    if (draft.amount.trim() && l.qty !== undefined) { next.qty = l.qty; if (l.unit) next.unit = l.unit; }
    if (draft.expires) next.expires = draft.expires;
    await db.pantry.put(next);
    close();
  };
  const close = () => { setDraft({ name: '', amount: '', expires: '' }); onClose(); };
  return (
    <BottomSheet open={!!item} onClose={close} title={item?.name ?? ''}>
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
        <TextField label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <TextField label="How much" hint="e.g. 2 lb, 3 cups, 12. Leave empty if you're not sure: it's counted as enough." value={draft.amount}
          onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
        <TextField label="Use by" type="date" value={draft.expires} onChange={(e) => setDraft({ ...draft, expires: e.target.value })} />
        <div className="flex gap-2">
          <Button variant="danger" className="flex-1" onClick={() => { if (item) void db.pantry.delete(item.id); close(); }}>Remove</Button>
          <Button type="submit" variant="primary" className="flex-1">Save</Button>
        </div>
      </form>
    </BottomSheet>
  );
}
