import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type FormEvent } from 'react';
import { Button, Card, Empty, Header, LinkButton, SectionTitle, StickyBar } from '../components/ui';
import { CheckIcon, TrashIcon } from '../components/icons';
import { db, newId, usePantry, usePlan, useRecipes, useSettings } from '../db';
import { pantryIndex, shoppingList, type ShopLine } from '../ingredients';

export function ShopScreen() {
  const plan = usePlan();
  const recipes = useRecipes();
  const pantry = usePantry();
  const settings = useSettings();
  const extras = useLiveQuery(() => db.extras.toArray());
  const checked = useLiveQuery(async () => new Set((await db.checked.toArray()).map((c) => c.key)));
  const [extra, setExtra] = useState('');
  const [copied, setCopied] = useState(false);

  const lines = useMemo(() => {
    if (!plan || !recipes || !pantry || !settings) return [];
    const times = new Map<string, number>();
    for (const s of plan.slots) if (s.recipeId) times.set(s.recipeId, (times.get(s.recipeId) ?? 0) + 1);
    const uses = recipes.filter((r) => times.has(r.id))
      .map((r) => ({ title: r.title, ingredients: r.ingredients, scale: (times.get(r.id)! * settings.people) / (r.servings || 1) }));
    return shoppingList(uses, pantryIndex(pantry.map((p) => p.name)));
  }, [plan, recipes, pantry, settings]);

  if (plan === undefined || !extras || !checked) return null;

  const toggle = (key: string) => (checked.has(key) ? db.checked.delete(key) : db.checked.put({ key }));
  const addExtra = (e: FormEvent) => {
    e.preventDefault();
    const name = extra.trim();
    if (!name) return;
    void db.extras.add({ id: newId(), name });
    setExtra('');
  };
  const ticked = [...lines.filter((l) => checked.has(l.key)).map((l) => l.name), ...extras.filter((x) => checked.has(x.id)).map((x) => x.name)];
  const toPantry = async () => {
    await db.transaction('rw', db.pantry, db.extras, db.checked, async () => {
      const have = new Set((await db.pantry.toArray()).map((p) => p.name.toLowerCase()));
      await db.pantry.bulkAdd(ticked.filter((n) => !have.has(n.toLowerCase())).map((name) => ({ id: newId(), name })));
      await db.extras.bulkDelete(extras.filter((x) => checked.has(x.id)).map((x) => x.id));
      await db.checked.clear();
    });
  };
  const asText = () => [...lines.map((l) => `- ${l.name}${l.amount ? ` (${l.amount})` : ''}`), ...extras.map((x) => `- ${x.name}`)].join('\n');
  const share = async () => {
    const text = `Shopping list\n${asText()}`;
    if (navigator.share) { await navigator.share({ text }).catch(() => undefined); return; }
    await navigator.clipboard.writeText(text);
    setCopied(true);
  };
  const order = (a: { key: string }, b: { key: string }) => Number(checked.has(a.key)) - Number(checked.has(b.key));

  return (
    <>
      <Header title="Shopping list">
        {(lines.length > 0 || extras.length > 0) && <Button variant="quiet" onClick={() => void share()}>{copied ? 'Copied' : 'Share'}</Button>}
      </Header>
      {!plan ? (
        <Empty title="No plan yet"><LinkButton to="/" variant="primary">Plan a week</LinkButton></Empty>
      ) : (
        <>
          <SectionTitle className="mb-2">For this week's plan · {lines.length}</SectionTitle>
          {lines.length === 0
            ? <p className="m-0 text-[15px] text-muted">You have everything the plan needs.</p>
            : <Card className="px-2"><ul className="m-0 list-none p-0">{[...lines].sort(order).map((l) => <Row key={l.key} line={l} done={checked.has(l.key)} onToggle={() => void toggle(l.key)} />)}</ul></Card>}
        </>
      )}
      <SectionTitle>Also buy</SectionTitle>
      {extras.length > 0 && (
        <Card className="mb-3 px-2">
          <ul className="m-0 list-none p-0">
            {extras.map((x) => ({ ...x, key: x.id })).sort(order).map((x) => (
              <Row key={x.id} line={{ key: x.id, name: x.name, amount: '', recipes: [] }} done={checked.has(x.id)} onToggle={() => void toggle(x.id)}
                onRemove={() => void db.transaction('rw', db.extras, db.checked, () => Promise.all([db.extras.delete(x.id), db.checked.delete(x.id)]))} />
            ))}
          </ul>
        </Card>
      )}
      <form onSubmit={addExtra} className="flex gap-2">
        <input aria-label="Add an item" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add an item"
          className="min-h-11 flex-1 rounded-2xl border border-control bg-surface px-4 text-[16px] text-ink placeholder:text-muted" />
        <Button type="submit">Add</Button>
      </form>
      {ticked.length > 0 && (
        <StickyBar>
          <Button variant="primary" block onClick={() => void toPantry()}>Put {ticked.length} ticked in the pantry</Button>
        </StickyBar>
      )}
    </>
  );
}

function Row({ line, done, onToggle, onRemove }: { line: ShopLine; done: boolean; onToggle: () => void; onRemove?: () => void }) {
  return (
    <li className="flex items-center border-t border-line-soft first:border-t-0">
      <button type="button" role="checkbox" aria-checked={done} onClick={onToggle}
        className="flex min-h-12 flex-1 items-center gap-3 border-0 bg-transparent px-2 py-2 text-left text-ink">
        <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${done ? 'border-brand-edge bg-brand text-on-brand' : 'border-control'}`}>
          {done && <CheckIcon size={16} />}
        </span>
        <span className={`flex flex-col ${done ? 'text-muted line-through' : ''}`}>
          <span className="text-[15px] font-medium first-letter:uppercase">{line.name}{line.amount && <span className="font-normal text-muted"> · {line.amount}</span>}</span>
          {line.recipes.length > 0 && <span className="text-[12px] text-muted">for {line.recipes.join(', ')}</span>}
        </span>
      </button>
      {onRemove && <button type="button" aria-label={`Remove ${line.name}`} onClick={onRemove} className="flex h-11 w-11 items-center justify-center border-0 bg-transparent text-muted"><TrashIcon /></button>}
    </li>
  );
}
