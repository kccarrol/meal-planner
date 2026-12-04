// Recipes: browse the library, delete recipes you don't want planned, and restore them.
// (Detail, edit, ratings and import come in M4 / M7.)
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { Banner, BottomSheet, Button, Card, SectionTitle, SegmentedControl, TextField } from '../components/ui';
import { db } from '../data/db';
import { todayISO } from '../data/hooks';
import { deleteRecipe, isActive, restoreRecipe } from '../data/recipes';
import type { MealType, Recipe } from '../data/schema';
import { normalizeName } from '../domain/match';

type Filter = 'all' | MealType;
const MEAL_LABEL: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' }, ...(Object.keys(MEAL_LABEL) as MealType[]).map((m) => ({ value: m, label: MEAL_LABEL[m] }))
];

const meta = (r: Recipe) =>
  [r.mealTypes.map((m) => MEAL_LABEL[m]).join(' / '), `${r.activeMin} min`, r.source === 'starter' ? 'Starter' : 'Yours'].join(' · ');

export function RecipesScreen() {
  const recipes = useLiveQuery(() => db.recipes.orderBy('title').toArray());
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Recipe | null>(null);
  const [justDeleted, setJustDeleted] = useState<Recipe | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);

  const active = useMemo(() => (recipes ?? []).filter(isActive), [recipes]);
  const deleted = useMemo(() => (recipes ?? []).filter((r) => !isActive(r)), [recipes]);
  const shown = active.filter((r) => (filter === 'all' || r.mealTypes.includes(filter))
    && (!q || normalizeName(r.title).includes(normalizeName(q))));

  async function remove(r: Recipe) {
    await deleteRecipe(db, r.id, todayISO());
    setSelected(null);
    setJustDeleted(r);
  }

  async function restore(r: Recipe) {
    await restoreRecipe(db, r.id);
    if (justDeleted?.id === r.id) setJustDeleted(null);
  }

  return (
    <>
      <ScreenHeader title="Recipes" />
      {recipes === undefined ? null : recipes.length === 0 ? (
        <EmptyState title="No recipes yet">The 60 starter recipes load the first time the app opens.</EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[15px]" data-testid="recipes-summary">
            <span className="font-semibold">{active.length} {active.length === 1 ? 'recipe' : 'recipes'}</span>
          </p>
          {justDeleted && (
            <Banner tone="blue" title={`Deleted “${justDeleted.title}”`}
              action={<Button onClick={() => void restore(justDeleted)}>Undo</Button>}>
              It won’t be planned any more.
            </Banner>
          )}
          <TextField label="Search recipes" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="overflow-x-auto">
            <SegmentedControl label="Meal" size="sm" value={filter} onChange={setFilter} options={FILTERS} />
          </div>
          {shown.length > 0 ? (
            <Card className="divide-y divide-line-soft">
              {shown.map((r) => (
                <button key={r.id} type="button" onClick={() => setSelected(r)}
                  className="flex min-h-14 w-full flex-col justify-center bg-transparent px-3.5 py-2.5 text-left text-ink">
                  <span className="text-[15px] font-semibold">{r.title}</span>
                  <span className="text-[13px] text-muted">{meta(r)}</span>
                </button>
              ))}
            </Card>
          ) : (
            <p className="text-[14px] text-muted">Nothing matches.</p>
          )}
          {deleted.length > 0 && (
            <>
              <div className="flex items-center justify-between">
                <SectionTitle>Deleted ({deleted.length})</SectionTitle>
                <Button variant="quiet" aria-expanded={showDeleted} onClick={() => setShowDeleted(!showDeleted)}>
                  {showDeleted ? 'Hide' : 'Show'}
                </Button>
              </div>
              {showDeleted && (
                <Card className="divide-y divide-line-soft">
                  {deleted.map((r) => (
                    <div key={r.id} className="flex min-h-14 items-center justify-between gap-3 px-3.5 py-2">
                      <span className="flex flex-col">
                        <span className="text-[15px] font-semibold text-muted">{r.title}</span>
                        <span className="text-[13px] text-muted">{meta(r)}</span>
                      </span>
                      <Button aria-label={`Restore ${r.title}`} onClick={() => void restore(r)}>Restore</Button>
                    </div>
                  ))}
                </Card>
              )}
            </>
          )}
        </div>
      )}
      <RecipeSheet recipe={selected} onClose={() => setSelected(null)} onDelete={(r) => void remove(r)} />
    </>
  );
}

function RecipeSheet({ recipe, onClose, onDelete }: { recipe: Recipe | null; onClose: () => void; onDelete: (r: Recipe) => void }) {
  return recipe ? <RecipeDetail key={recipe.id} recipe={recipe} onClose={onClose} onDelete={onDelete} /> : null;
}

function RecipeDetail({ recipe, onClose, onDelete }: { recipe: Recipe; onClose: () => void; onDelete: (r: Recipe) => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <BottomSheet open onClose={onClose} title={recipe.title}
      footer={confirming ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[14px]">Delete this recipe? It won’t be planned again. You can restore it from “Deleted” below the list.</p>
          <div className="flex gap-3">
            <Button className="h-[50px]" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="danger" block onClick={() => onDelete(recipe)}>Delete recipe</Button>
          </div>
        </div>
      ) : (
        <Button variant="danger" block onClick={() => setConfirming(true)}>Delete…</Button>
      )}>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[14px] text-muted">{meta(recipe)} · serves {recipe.servings} · {recipe.totalMin} min total</p>
        {recipe.steps.length > 0 && (
          <ol className="m-0 flex flex-col gap-2 pl-5 text-[15px]">
            {recipe.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        )}
      </div>
    </BottomSheet>
  );
}
