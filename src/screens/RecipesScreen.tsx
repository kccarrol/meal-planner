// Recipes list (DESIGN §4, M4): search; meal type; quick filters (favorites, time, packable, nut-free, cuisine).
// Filters live in the address, so coming back from a recipe keeps them.
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { Button, Card, Chip, SectionTitle, SegmentedControl, Tag, TextField } from '../components/ui';
import { db } from '../data/db';
import {
  CUISINE_LABEL, CUISINES, filterRecipes, formatMinutes, MEAL_LABEL, MEAL_TYPES, restoreDeletedRecipe, type Cuisine, type RecipeCard, type RecipeFilter
} from '../data/recipes';
import type { MealType } from '../data/schema';
import { formatCents } from '../domain/money';
import { useDeletedRecipes, useRecipeCards } from './recipes/useRecipes';
import { useLiveQuery } from 'dexie-react-hooks';
import { ownRecipeIds, packRecipes } from '../data/share';
import { useShare } from '../components/useShare';

type Toggle = 'fav' | 'quick' | 'weeknight' | 'packable' | 'nutfree';
const TOGGLES: { key: Toggle; label: string }[] = [
  { key: 'fav', label: 'Favorites' },
  { key: 'quick', label: '15 min or less' },
  { key: 'weeknight', label: '45 min or less' },
  { key: 'packable', label: 'Packable' },
  { key: 'nutfree', label: 'Nut-free' }
];

export function RecipesScreen() {
  const cards = useRecipeCards();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const meal = (params.get('meal') ?? 'all') as MealType | 'all';
  const cuisine = params.get('cuisine') as Cuisine | null;
  const on = new Set((params.get('f') ?? '').split(',').filter(Boolean) as Toggle[]);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };
  const toggle = (k: Toggle) => {
    const s = new Set(on);
    if (s.has(k)) s.delete(k);
    else {
      s.add(k);
      if (k === 'quick') s.delete('weeknight');        // the two time limits are either/or
      if (k === 'weeknight') s.delete('quick');
    }
    update({ f: [...s].join(',') || null });
  };

  const filter: RecipeFilter = {
    q,
    ...(meal !== 'all' ? { mealType: meal } : {}),
    ...(cuisine ? { cuisine } : {}),
    favorites: on.has('fav'),
    packable: on.has('packable'),
    nutFree: on.has('nutfree'),
    ...(on.has('quick') ? { maxActiveMin: 15 } : on.has('weeknight') ? { maxActiveMin: 45 } : {})
  };
  const shown = cards ? filterRecipes(cards, filter) : [];
  const filtering = on.size > 0 || !!cuisine || !!q || meal !== 'all';
  // Chips can scroll out of sight, so the active ones are also listed under the count.
  const active = [
    ...(meal !== 'all' ? [MEAL_LABEL[meal]] : []),
    ...TOGGLES.filter((t) => on.has(t.key)).map((t) => t.label),
    ...(cuisine ? [CUISINE_LABEL[cuisine]] : [])
  ];

  return (
    <>
      <ScreenHeader title="Recipes" action={
        <div className="flex gap-2">
          <Button onClick={() => nav('/recipes/import')}>Import</Button>
          <Button variant="primary" onClick={() => nav('/recipes/new')}>+ New</Button>
        </div>
      } />
      <div className="flex flex-col gap-3">
        <TextField label="Search recipes" type="search" value={q} onChange={(e) => update({ q: e.target.value || null })} />
        <div className="overflow-x-auto">
          <SegmentedControl label="Meal" size="sm" value={meal} onChange={(v) => update({ meal: v === 'all' ? null : v })}
            options={[{ value: 'all', label: 'All' }, ...MEAL_TYPES.map((m) => ({ value: m, label: MEAL_LABEL[m] }))]} />
        </div>
        <div role="group" aria-label="Filters" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
          {TOGGLES.map((t) => <span key={t.key} className="shrink-0"><Chip selected={on.has(t.key)} onToggle={() => toggle(t.key)}>{t.label}</Chip></span>)}
          {CUISINES.filter((c) => c !== 'other').map((c) => (
            <span key={c} className="shrink-0">
              <Chip selected={cuisine === c} onToggle={() => update({ cuisine: cuisine === c ? null : c })}>{CUISINE_LABEL[c]}</Chip>
            </span>
          ))}
        </div>

        {cards === undefined ? null : (
          <>
            <div className="flex min-h-11 items-center justify-between">
              <div className="flex min-w-0 flex-col">
                <p className="m-0 text-[15px]" data-testid="recipe-count">
                  <span className="font-semibold">{shown.length} {shown.length === 1 ? 'recipe' : 'recipes'}</span>
                  {filtering && <span className="text-muted"> of {cards.length}</span>}
                </p>
                {active.length > 0 && <span className="truncate text-[13px] text-muted" data-testid="active-filters">{active.join(' · ')}</span>}
              </div>
              {filtering && <Button variant="quiet" onClick={() => setParams({}, { replace: true })}>Clear</Button>}
            </div>
            {shown.length === 0 ? (
              <EmptyState title="No recipes match">Try fewer filters, or add your own with “+ New”.</EmptyState>
            ) : (
              <Card className="divide-y divide-line-soft">
                {shown.map((c) => <RecipeRow key={c.recipe.id} card={c} back={`/recipes${params.size ? `?${params}` : ''}`} />)}
              </Card>
            )}
          </>
        )}
        <ShareOwnSection />
        <DeletedSection />
      </div>
    </>
  );
}

/** Send the household's own recipes to the other phone in one go. */
function ShareOwnSection() {
  const own = useLiveQuery(() => ownRecipeIds(db));
  const sharing = useShare();
  if (!own?.length) return null;
  return (
    <section className="flex flex-col gap-1">
      <Button variant="quiet" disabled={sharing.busy} onClick={() => void sharing.share(() => packRecipes(db, own))}>
        Share my recipes ({own.length})
      </Button>
      {sharing.note && <p role="status" className="m-0 text-center text-[13px] text-muted">{sharing.note}</p>}
    </section>
  );
}

/** Deleted starter recipes, folded away, each with a way to bring it back. */
function DeletedSection() {
  const deleted = useDeletedRecipes();
  const [open, setOpen] = useState(false);
  if (!deleted?.length) return null;
  return (
    <section>
      <div className="flex items-center justify-between">
        <SectionTitle>Deleted ({deleted.length})</SectionTitle>
        <Button variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</Button>
      </div>
      {open && (
        <Card className="divide-y divide-line-soft">
          {deleted.map((r) => (
            <div key={r.id} className="flex min-h-14 items-center justify-between gap-3 px-3.5 py-2">
              <span className="flex min-w-0 flex-col">
                <span className="text-[15px] font-semibold text-muted">{r.title}</span>
                <span className="text-[13px] text-muted">{r.mealTypes.map((m) => MEAL_LABEL[m]).join(' / ')} · {r.source === 'starter' ? 'Starter' : 'Your version'}</span>
              </span>
              <Button aria-label={`Restore ${r.title}`} onClick={() => void restoreDeletedRecipe(db, r.id)}>Restore</Button>
            </div>
          ))}
        </Card>
      )}
    </section>
  );
}

function RecipeRow({ card: { recipe: r, facts, costCents, rating }, back }: { card: RecipeCard; back: string }) {
  const meta = [
    r.mealTypes.map((m) => MEAL_LABEL[m]).join(' / '),
    formatMinutes(r.activeMin),
    `${Math.round(facts.perServing.kcal)} cal`
  ].join(' · ');
  return (
    <Link to={`/recipes/${encodeURIComponent(r.id)}`} state={{ back }} className="flex min-h-16 items-center justify-between gap-3 px-3.5 py-2.5 text-ink no-underline">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[15px] font-semibold leading-snug">{r.title}</span>
        <span className="text-[13px] text-muted">{meta}</span>
        {(rating || !facts.verified || r.source !== 'starter') && (
          <span className="mt-0.5 flex flex-wrap gap-1.5">
            {rating === 'fav' && <Tag tone="brand">★ Favorite</Tag>}
            {rating === 'dislike' && <Tag>Not planned</Tag>}
            {!facts.verified && <Tag tone="orange">Not checked for nuts</Tag>}
            {r.source !== 'starter' && <Tag>{r.starterId ? 'Your version' : 'Yours'}</Tag>}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className="text-[15px] font-semibold tabular-nums">{formatCents(costCents)}</span>
        <span className="text-[12px] text-muted">a serving</span>
      </span>
    </Link>
  );
}
