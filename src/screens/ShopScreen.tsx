// Shopping (DESIGN §4, SHOP-1…8): the approved plan's list by store and aisle. Check-off is one tap and puts the food in
// the pantry at its estimated price; prices are corrected by tapping them, and only mentioned after "Done shopping".
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../components/EmptyState';
import { ScreenHeader } from '../components/ScreenHeader';
import { Banner, BottomSheet, Button, Card, SectionTitle, Tag, TextField } from '../components/ui';
import { db } from '../data/db';
import { todayISO, useIngredients, useSettings } from '../data/hooks';
import type { Id, ISODate, ShoppingItem } from '../data/schema';
import { addExtra, doneShopping, lastUses, removeItem, setPrice, storageFor, storeLists, toggleBought, type ListRow } from '../data/shopping';
import { addDays, weekStart } from '../domain/dates';
import { formatCents } from '../domain/money';
import { planForWeek } from '../planner/plans';
import { refreshList, replanFromToday } from '../planner/week';

const dateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmtDate = (d: ISODate) => dateFmt.format(new Date(`${d}T00:00:00Z`));

export function ShopScreen() {
  const settings = useSettings();
  const ings = useIngredients();
  const today = todayISO();
  const thisWeek = weekStart(today, settings?.shoppingDay ?? 'sat');
  const data = useLiveQuery(async () => {
    const r = (await planForWeek(db, thisWeek)) ?? (await planForWeek(db, addDays(thisWeek, 7)));
    if (!r) return null;
    const ids = [...new Set(r.meals.map((m) => m.recipeId).filter((x): x is Id => !!x))];
    const [stores, lines] = await Promise.all([db.stores.orderBy('sortOrder').toArray(), db.recipeIngredients.where('recipeId').anyOf(ids).toArray()]);
    return { r, stores, lines };
  }, [thisWeek]);
  const [storeIdx, setStoreIdx] = useState(0);
  const [priceFor, setPriceFor] = useState<ShoppingItem | null>(null);
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const lists = useMemo(() => {
    if (!data || !ings) return [];
    const stores = data.stores.length ? data.stores : [{ id: 'store', name: 'Store', sortOrder: 0 }];
    return storeLists(data.r.shopping, ings.byId, stores);
  }, [data, ings]);
  const freeze = useMemo(() => {
    if (!data || !ings) return new Set<Id>();
    const last = lastUses(data.r.meals, data.lines);
    const out = new Set<Id>();
    for (const item of data.r.shopping) {
      const ing = item.ingredientId ? ings.byId.get(item.ingredientId) : undefined;
      if (ing && ing.trackMode === 'quantity' && storageFor(ing, data.r.plan.startDate, last.get(ing.id)) === 'freezer' && ing.aisle !== 'frozen') out.add(item.id);
    }
    return out;
  }, [data, ings]);

  if (data === undefined || !ings || settings === undefined) return null;
  const r = data?.r;
  if (!r || r.plan.status === 'draft') {
    return (
      <>
        <ScreenHeader title="Shopping" />
        <EmptyState title={r ? 'Your plan is waiting' : 'No list yet'}>
          <p className="m-0 mb-3">{r ? 'Check the week’s plan, then tap “Looks good · make my list”.' : 'Plan the week first. The list holds only what you don’t already have, in real package sizes.'}</p>
          <Link to="/plan" className="flex h-[50px] items-center justify-center rounded-xl border border-green bg-green text-[15px] font-semibold text-white no-underline">
            Go to the week plan
          </Link>
        </EmptyState>
      </>
    );
  }

  const list = lists[Math.min(storeIdx, Math.max(0, lists.length - 1))];
  const run = async (what: string, f: () => Promise<unknown>) => { setBusy(what); try { await f(); } finally { setBusy(null); } };
  const done = !!r.plan.doneShoppingAt;
  const notBought = r.shopping.filter((i) => i.state === 'notBought' && !i.isExtra);
  const allStores = data.stores.length ? data.stores : [{ id: 'store', name: 'Store', sortOrder: 0 }];

  return (
    <>
      <ScreenHeader eyebrow={`For ${fmtDate(r.plan.startDate)} – ${fmtDate(addDays(r.plan.startDate, 6))}`} title="Shopping" />
      {lists.length > 1 && (
        <div role="tablist" aria-label="Stores" className="mb-3 flex gap-2">
          {lists.map((l, i) => (
            <button key={l.store.id} type="button" role="tab" aria-selected={list === l} onClick={() => setStoreIdx(i)}
              className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${list === l ? 'border-green bg-green-tint text-green-ink' : 'border-control bg-surface text-ink'}`}>
              {l.store.name} · {formatCents(l.totalCents)}
            </button>
          ))}
        </div>
      )}

      {done && (
        <div className="mb-3 flex flex-col gap-2">
          <Banner tone="green" title={`Shopping done ${fmtDate(r.plan.doneShoppingAt!)}`}>
            Prices are estimates where you didn’t change them. Tap any price to correct it; future plans use it.
          </Banner>
          {notBought.length > 0 && !(r.plan.replannedAt && r.plan.replannedAt >= r.plan.doneShoppingAt!) && (
            <Banner tone="orange" title={`${notBought.length} ${notBought.length === 1 ? 'thing' : 'things'} not bought`}
              action={<Button variant="secondary" disabled={!!busy} onClick={() => void run('Replanning', () => replanFromToday(db, r.plan.id, today < r.plan.startDate ? r.plan.startDate : today))}>Replan</Button>}>
              Replan the meals that needed {notBought.length === 1 ? 'it' : 'them'} around what you have.
            </Banner>
          )}
        </div>
      )}

      {list ? (
        <>
          <p className="m-0 mb-1 text-[15px]" data-testid="shop-summary">
            <span className="font-semibold">{formatCents(list.totalCents)} estimated</span>
            <span className="text-muted"> · {formatCents(list.inCartCents)} in the cart · {list.left} left</span>
          </p>
          {list.aisles.map((a) => (
            <section key={a.aisle} aria-label={a.label}>
              <SectionTitle>{a.label}</SectionTitle>
              <Card className="divide-y divide-line-soft">
                {a.rows.map((row) => (
                  <Row key={row.item.id} row={row} freeze={freeze.has(row.item.id)}
                    onToggle={() => void toggleBought(db, row.item.id, today)}
                    onPrice={() => setPriceFor(row.item)} />
                ))}
              </Card>
            </section>
          ))}
        </>
      ) : <EmptyState title="Nothing to buy">Everything the plan needs is already in your pantry.</EmptyState>}

      <SectionTitle>Something else?</SectionTitle>
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void addExtra(db, r.plan.id, list?.store.id ?? allStores[0]!.id, extra).then(() => setExtra('')); }}>
        <div className="flex-1"><TextField label="Add to the list" hint="Not counted in the plan’s cost" placeholder="Paper towels" value={extra} onChange={(e) => setExtra(e.target.value)} /></div>
        <Button type="submit" className="mb-[22px]" disabled={!extra.trim()}>Add</Button>
      </form>

      {!done && (
        <div className="sticky bottom-0 -mx-5 mt-5 flex flex-col gap-1.5 border-t border-line-soft bg-bg/95 px-5 pb-2 pt-2.5 backdrop-blur">
          {busy && <p role="status" className="m-0 text-center text-[13px] text-muted">{busy}…</p>}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <Button className="!px-3" disabled={!!busy} onClick={() => void run('Checking the pantry', () => refreshList(db, r.plan.id, today))}>Refresh</Button>
            <Button variant="primary" disabled={!!busy} onClick={() => void run('Saving', () => doneShopping(db, r.plan.id, today))}>
              Done shopping
            </Button>
          </div>
        </div>
      )}

      <PriceSheet item={priceFor} name={priceFor ? (priceFor.ingredientId ? ings.byId.get(priceFor.ingredientId)?.name : priceFor.freeText) ?? '' : ''}
        onClose={() => setPriceFor(null)} onSave={(c) => { const it = priceFor!; setPriceFor(null); void setPrice(db, it.id, c, today); }}
        onRemove={priceFor?.isExtra ? () => { const it = priceFor; setPriceFor(null); void removeItem(db, it.id); } : undefined} />
    </>
  );
}

function Row({ row, freeze, onToggle, onPrice }: { row: ListRow; freeze: boolean; onToggle: () => void; onPrice: () => void }) {
  const got = row.item.state === 'bought';
  const missed = row.item.state === 'notBought';
  return (
    <div className="flex min-h-14 items-center gap-3 px-3 py-2">
      <button type="button" role="checkbox" aria-checked={got} aria-label={`Got ${row.name}`} onClick={onToggle}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-transparent`}>
        <span aria-hidden className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-[15px] font-bold ${got ? 'border-green bg-green text-white' : 'border-control text-transparent'}`}>✓</span>
      </button>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`text-[15px] font-semibold ${got ? 'text-muted line-through' : ''}`}>{row.name}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
          {row.amount}
          {freeze && !got && <Tag tone="blue">Freeze some</Tag>}
          {missed && <Tag tone="orange">Not bought</Tag>}
        </span>
      </span>
      {!row.item.isExtra || row.item.state !== 'bought' ? (
        <button type="button" onClick={onPrice} aria-label={row.item.isExtra ? `Edit ${row.name}` : `Price of ${row.name}: ${formatCents(row.cents)}. Change`}
          className="min-h-11 shrink-0 rounded-lg bg-transparent px-1 text-right text-[15px] font-semibold tabular-nums text-ink">
          {row.item.isExtra ? <span className="text-[13px] text-muted">Edit</span> : formatCents(row.cents)}
        </button>
      ) : null}
    </div>
  );
}

function PriceSheet({ item, name, onClose, onSave, onRemove }: {
  item: ShoppingItem | null; name: string; onClose: () => void; onSave: (cents: number) => void; onRemove?: () => void;
}) {
  const [text, setText] = useState('');
  const cents = Math.round(Number(text.replace(/[$,\s]/g, '')) * 100);
  const valid = text.trim() !== '' && Number.isFinite(cents) && cents >= 0;
  return (
    <BottomSheet open={!!item} onClose={() => { setText(''); onClose(); }} title={name}
      footer={item && !item.isExtra ? <Button variant="primary" block disabled={!valid} onClick={() => { onSave(cents); setText(''); }}>Save price</Button>
        : onRemove ? <Button variant="danger" block onClick={onRemove}>Take it off the list</Button> : undefined}>
      {item && !item.isExtra && (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm text-muted">Estimated {formatCents(item.estCents)}. What did it cost?</p>
          <TextField label="Price paid" inputMode="decimal" placeholder={(item.actualCents ?? item.estCents) / 100 + ''} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      )}
      {item?.isExtra && <p className="m-0 text-sm text-muted">Something you added that isn’t part of the plan.</p>}
    </BottomSheet>
  );
}
