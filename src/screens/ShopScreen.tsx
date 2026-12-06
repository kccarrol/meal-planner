import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { BottomSheet, Button, Card, Empty, Header, LinkButton, SectionTitle, StickyBar, TextField } from '../components/ui';
import { CheckIcon, TrashIcon } from '../components/icons';
import { db, newId, usePantry, usePlan, usePrices, useRecipes, useSettings } from '../db';
import { estimateExpiry, itemKey, makePrices, packKey, shoppingList, type ShopLine } from '../kitchen';
import { dollars, planUses } from '../planner';
import type { PantryItem } from '../types';

export function ShopScreen() {
  const plan = usePlan();
  const recipes = useRecipes();
  const pantry = usePantry();
  const settings = useSettings();
  const priceRows = usePrices();
  const extras = useLiveQuery(() => db.extras.toArray());
  const checked = useLiveQuery(async () => new Set((await db.checked.toArray()).map((c) => c.key)));
  const [extra, setExtra] = useState('');
  const [copied, setCopied] = useState(false);
  const [pricing, setPricing] = useState<ShopLine | null>(null);

  const prices = useMemo(() => makePrices(priceRows ?? []), [priceRows]);
  const lines = useMemo(() => {
    if (!plan || !recipes || !pantry || !settings) return [];
    return shoppingList(planUses(plan.slots, { recipes: new Map(recipes.map((r) => [r.id, r])), settings }), pantry, prices);
  }, [plan, recipes, pantry, settings, prices]);

  if (plan === undefined || !extras || !checked) return null;

  const toggle = (key: string) => (checked.has(key) ? db.checked.delete(key) : db.checked.put({ key }));
  const addExtra = (e: FormEvent) => {
    e.preventDefault();
    const name = extra.trim();
    if (!name) return;
    void db.extras.add({ id: newId(), name });
    setExtra('');
  };
  const tickedLines = lines.filter((l) => checked.has(l.key));
  const tickedExtras = extras.filter((x) => checked.has(x.id));
  const toPantry = async () => {
    const added: PantryItem[] = [
      ...tickedLines.map((l) => ({ id: newId(), name: l.name, ...l.stocked, expires: estimateExpiry(l.name) })),
      ...tickedExtras.map((x) => ({ id: newId(), name: x.name, expires: estimateExpiry(x.name) }))
    ];
    await db.transaction('rw', db.pantry, db.extras, db.checked, async () => {
      await db.pantry.bulkAdd(added.map((i) => Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined)) as PantryItem));
      await db.extras.bulkDelete(tickedExtras.map((x) => x.id));
      await db.checked.clear();
    });
  };
  const total = lines.reduce((t, l) => t + (l.cents ?? 0), 0);
  const unpriced = lines.filter((l) => l.cents === undefined).length;
  const asText = () => [...lines.map((l) => `- ${l.name}${l.buy ? ` (${l.buy})` : l.amount ? ` (${l.amount})` : ''}`), ...extras.map((x) => `- ${x.name}`)].join('\n');
  const share = async () => {
    const text = `Shopping list (about ${dollars(total)})\n${asText()}`;
    if (navigator.share) { await navigator.share({ text }).catch(() => undefined); return; }
    await navigator.clipboard.writeText(text);
    setCopied(true);
  };
  const order = (a: { key: string }, b: { key: string }) => Number(checked.has(a.key)) - Number(checked.has(b.key));
  const ticked = tickedLines.length + tickedExtras.length;

  return (
    <>
      <Header title="Shopping list">
        {(lines.length > 0 || extras.length > 0) && <Button variant="quiet" onClick={() => void share()}>{copied ? 'Copied' : 'Share'}</Button>}
      </Header>
      {!plan ? (
        <Empty title="No plan yet"><LinkButton to="/" variant="primary">Plan a week</LinkButton></Empty>
      ) : (
        <>
          {lines.length > 0 && (
            <div className="mb-3 rounded-card bg-linear-to-br from-[#A8D8FB] to-[#5AAEF2] px-5 py-4 text-on-brand shadow-hero">
              <span className="text-[13px] font-semibold">Estimated total</span>
              <p className="m-0 font-display text-[28px] font-bold leading-tight">{dollars(total)}</p>
              <span className="text-[12px]">{unpriced ? `${unpriced} item${unpriced === 1 ? ' has' : 's have'} no price · ` : ''}Tap a price to correct it</span>
            </div>
          )}
          <SectionTitle className="mb-2">For this week's plan · {lines.length}</SectionTitle>
          {lines.length === 0
            ? <p className="m-0 text-[15px] text-muted">You have everything the plan needs.</p>
            : (
              <Card className="px-2">
                <ul className="m-0 list-none p-0">
                  {[...lines].sort(order).map((l) => (
                    <Row key={l.key} done={checked.has(l.key)} onToggle={() => void toggle(l.key)} name={l.name}
                      detail={[l.buy ?? l.amount, l.recipes.length ? `for ${l.recipes.join(', ')}` : ''].filter(Boolean).join(' · ')}
                      price={<button type="button" onClick={() => setPricing(l)} className="min-h-11 shrink-0 border-0 bg-transparent px-2 text-[15px] font-semibold text-brand-text">
                        {l.cents === undefined ? 'Add price' : dollars(l.cents)}
                      </button>} />
                  ))}
                </ul>
              </Card>
            )}
        </>
      )}
      <SectionTitle>Also buy</SectionTitle>
      {extras.length > 0 && (
        <Card className="mb-3 px-2">
          <ul className="m-0 list-none p-0">
            {extras.map((x) => ({ ...x, key: x.id })).sort(order).map((x) => (
              <Row key={x.id} name={x.name} done={checked.has(x.id)} onToggle={() => void toggle(x.id)}
                price={<button type="button" aria-label={`Remove ${x.name}`} onClick={() => void db.transaction('rw', db.extras, db.checked, () => Promise.all([db.extras.delete(x.id), db.checked.delete(x.id)]))}
                  className="flex h-11 w-11 shrink-0 items-center justify-center border-0 bg-transparent text-muted"><TrashIcon /></button>} />
            ))}
          </ul>
        </Card>
      )}
      <form onSubmit={addExtra} className="flex gap-2">
        <input aria-label="Add an item" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add an item"
          className="min-h-11 flex-1 rounded-2xl border border-control bg-surface px-4 text-[16px] text-ink placeholder:text-muted" />
        <Button type="submit">Add</Button>
      </form>
      {ticked > 0 && (
        <StickyBar>
          <Button variant="primary" block onClick={() => void toPantry()}>Put {ticked} ticked in the pantry</Button>
        </StickyBar>
      )}
      <PriceSheet line={pricing} onClose={() => setPricing(null)} priceOf={(k) => priceRows?.find((r) => r.key === k)?.cents} />
    </>
  );
}

function Row({ name, detail, done, onToggle, price }: { name: string; detail?: string; done: boolean; onToggle: () => void; price?: ReactNode }) {
  return (
    <li className="flex items-center border-t border-line-soft first:border-t-0">
      <button type="button" role="checkbox" aria-checked={done} onClick={onToggle}
        className="flex min-h-12 flex-1 items-center gap-3 border-0 bg-transparent px-2 py-2 text-left text-ink">
        <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${done ? 'border-brand-edge bg-brand text-on-brand' : 'border-control'}`}>
          {done && <CheckIcon size={16} />}
        </span>
        <span className={`flex flex-col ${done ? 'text-muted line-through' : ''}`}>
          <span className="text-[15px] font-medium first-letter:uppercase">{name}</span>
          {detail && <span className="text-[12px] text-muted">{detail}</span>}
        </span>
      </button>
      {price}
    </li>
  );
}

/** Correct the price of each pack size (built-in foods), or say what something usually costs (anything else). */
function PriceSheet({ line, onClose, priceOf }: { line: ShopLine | null; onClose: () => void; priceOf: (key: string) => number | undefined }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const rows = !line ? [] : line.food && line.packs
    ? line.packs.map((p) => ({ key: packKey(line.food!, p), label: p.label, cents: priceOf(packKey(line.food!, p)) ?? p.cents }))
    : [{ key: itemKey(line.key), label: `What you usually pay for ${line.name}`, cents: priceOf(itemKey(line.key)) }];
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const puts = Object.entries(values).map(([key, v]) => ({ key, cents: Math.round(Number(v.replace(/[$,\s]/g, '')) * 100) }))
      .filter((r) => Number.isFinite(r.cents) && r.cents >= 0);
    await db.prices.bulkPut(puts);
    setValues({});
    onClose();
  };
  return (
    <BottomSheet open={!!line} onClose={() => { setValues({}); onClose(); }} title={line ? `Price of ${line.name}` : ''}>
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
        {line?.food && <p className="m-0 text-[14px] text-muted">Built-in prices are estimates. Change them to what your store charges; the list buys whichever pack works out cheapest.</p>}
        {rows.map((r) => (
          <TextField key={r.key} label={r.label} inputMode="decimal" placeholder="$0.00"
            value={values[r.key] ?? (r.cents !== undefined ? (r.cents / 100).toFixed(2) : '')}
            onChange={(e) => setValues({ ...values, [r.key]: e.target.value })} />
        ))}
        <Button type="submit" variant="primary" block>Save</Button>
      </form>
    </BottomSheet>
  );
}
