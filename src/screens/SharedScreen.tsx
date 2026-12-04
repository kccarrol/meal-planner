// Open something shared from the other phone (recipes, the week's plan, the shopping list): pick the file, see what's
// in it, then add it. A week replaces this phone's plan for that week, so the confirm step says so.
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ScreenHeader } from '../components/ScreenHeader';
import { Banner, Button, Card, StickyBar } from '../components/ui';
import { db } from '../data/db';
import { importShare, parseShare, previewShare, ShareError, type SharePack, type SharePreview } from '../data/share';
import { fmtDate } from './mealText';
import { BackLink } from './recipes/RecipeScreen';

export function SharedScreen() {
  const nav = useNavigate();
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ pack: SharePack; preview: SharePreview } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(null); setPending(null);
    try {
      const pack = parseShare(await f.text());
      setPending({ pack, preview: await previewShare(db, pack) });
    } catch (e) { setError(e instanceof ShareError ? e.message : 'That file couldn’t be read.'); }
    if (file.current) file.current.value = '';
  }

  async function add() {
    if (!pending) return;
    setBusy(true);
    try {
      await importShare(db, pending.pack);
      const { pack } = pending;
      if (pack.what === 'plan') nav('/plan');
      else if (pack.what === 'list') nav('/shop');
      else if (pack.recipes.length === 1) nav(`/recipes/${encodeURIComponent(pack.recipes[0]!.recipe.id)}`, { replace: true });
      else nav('/recipes');
    } catch (e) {
      setError(e instanceof ShareError ? e.message : 'Adding it failed, so nothing was changed.');
      setBusy(false);
    }
  }

  return (
    <>
      <BackLink to="/settings" label="‹ Settings" />
      <ScreenHeader title="Open a shared file" />
      <div className="flex flex-col gap-3">
        {!pending && (
          <Card className="flex flex-col gap-3 px-4 py-3.5">
            <p className="m-0 text-[15px]">Recipes, plans and shopping lists shared from Meal Planner come with a small file. Add what’s in it to this phone.</p>
            <ol className="m-0 flex flex-col gap-1 pl-5 text-[13px] text-muted">
              <li>In the message, tap the file, then the share button, then <strong>Save to Files</strong>.</li>
              <li>Come back here and choose it.</li>
            </ol>
            <Button variant="primary" block onClick={() => file.current?.click()}>Choose the file</Button>
          </Card>
        )}
        <input ref={file} type="file" accept=".txt,.json,text/plain,application/json" aria-label="Shared file" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        {error && <Banner tone="orange" title="Couldn’t open that">{error}</Banner>}
        {pending && <Preview p={pending.preview} />}
      </div>
      {pending && (
        <StickyBar status={busy ? 'Adding' : null}>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <Button disabled={busy} onClick={() => setPending(null)}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={() => void add()}>{addLabel(pending.preview)}</Button>
          </div>
        </StickyBar>
      )}
    </>
  );
}

function addLabel(p: SharePreview): string {
  if (p.what === 'recipes') return p.newRecipes.length + p.updatedRecipes.length ? 'Add to my recipes' : 'Done';
  return p.week?.replacesPlan ? 'Replace my plan' : p.what === 'list' ? 'Add the list' : 'Add the plan';
}

function Preview({ p }: { p: SharePreview }) {
  const when = new Date(p.sharedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const w = p.week;
  return (
    <Card className="flex flex-col gap-2 px-4 py-3.5">
      <p className="m-0 text-[13px] text-muted">Shared {when}</p>
      {w && (
        <>
          <p className="m-0 font-display text-xl font-bold" data-testid="shared-what">
            {p.what === 'list' ? 'Shopping list' : 'Meal plan'} for the week of {fmtDate(w.startDate)}
          </p>
          <p className="m-0 text-[15px]">{w.meals} meals and {w.items} things on the shopping list, with what’s already been checked off.</p>
          {w.replacesPlan && <Banner tone="orange" title="Replaces your plan for that week">Your plan and shopping list for that week, and anything checked off on this phone, will be replaced.</Banner>}
          {w.differentStart && <Banner tone="info" title="Different shopping day">That week starts on a different day than your shopping day in Settings, so it may not show as this week’s plan.</Banner>}
          <p className="m-0 text-[13px] text-muted">Your pantry isn’t changed: each phone keeps its own.</p>
        </>
      )}
      {!w && <p className="m-0 font-display text-xl font-bold" data-testid="shared-what">{p.newRecipes.length + p.updatedRecipes.length === 1 ? 'A recipe' : 'Recipes'}</p>}
      {p.newRecipes.length > 0 && <RecipeList title={w ? 'Recipes it uses, added to yours' : 'New'} names={p.newRecipes} />}
      {p.updatedRecipes.length > 0 && <RecipeList title="Replaces your copy of" names={p.updatedRecipes} />}
      {!w && !p.newRecipes.length && !p.updatedRecipes.length && <p className="m-0 text-[15px]">You already have {p.what === 'recipes' ? 'these recipes' : 'this'}.</p>}
    </Card>
  );
}

function RecipeList({ title, names }: { title: string; names: string[] }) {
  return (
    <div>
      <p className="m-0 text-[13px] font-semibold text-muted">{title}</p>
      <ul className="m-0 pl-5 text-[15px]">{names.map((n) => <li key={n}>{n}</li>)}</ul>
    </div>
  );
}
