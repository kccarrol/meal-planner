// Recipes: browse by meal type and choose which meals each recipe is for (PLAN M4, first slice).
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { BottomSheet, Button, Card, SegmentedControl, TextField } from '../components/ui';
import { db } from '../data/db';
import { MEAL_TYPE_LABEL, MEAL_TYPES, mealTypesText, setMealTypes, sortMealTypes } from '../data/recipes';
import type { MealType, Recipe } from '../data/schema';
import { normalizeName } from '../domain/match';

type Filter = 'all' | MealType;

export function RecipesScreen() {
  const recipes = useLiveQuery(() => db.recipes.orderBy('title').toArray());
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Recipe | null>(null);

  const shown = useMemo(() => (recipes ?? []).filter((r) => (filter === 'all' || r.mealTypes.includes(filter))
    && (!q || normalizeName(r.title).includes(normalizeName(q)))), [recipes, filter, q]);

  return (
    <>
      <ScreenHeader title="Recipes" />
      {recipes === undefined ? null : recipes.length === 0 ? (
        <EmptyState title="No recipes yet">The starter recipes load the first time the app opens.</EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          <TextField label="Search" placeholder="Recipe name" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="overflow-x-auto">
            <SegmentedControl
              label="Show recipes for"
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[{ value: 'all', label: 'All' }, ...MEAL_TYPES.map((t) => ({ value: t, label: MEAL_TYPE_LABEL[t] }))]}
            />
          </div>
          <p className="m-0 text-[13px] text-muted" data-testid="recipe-count">{shown.length} {shown.length === 1 ? 'recipe' : 'recipes'}</p>
          {shown.length > 0 && (
            <Card>
              <ul className="m-0 list-none p-0">
                {shown.map((r) => (
                  <li key={r.id} className="border-b border-line-soft last:border-b-0">
                    <button type="button" onClick={() => setEditing(r)} className="flex min-h-14 w-full flex-col items-start gap-0.5 px-4 py-2.5 text-left">
                      <span className="text-[15px] font-semibold">{r.title}</span>
                      <span className="text-[13px] text-muted">{mealTypesText(r.mealTypes)} · {r.activeMin} min</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
      <MealTypeSheet recipe={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function MealTypeSheet({ recipe, onClose }: { recipe: Recipe | null; onClose: () => void }) {
  return (
    <BottomSheet open={recipe !== null} onClose={onClose} title={recipe?.title ?? ''}>
      {recipe && <MealTypeForm key={recipe.id} recipe={recipe} onDone={onClose} />}
    </BottomSheet>
  );
}

function MealTypeForm({ recipe, onDone }: { recipe: Recipe; onDone: () => void }) {
  const [types, setTypes] = useState<MealType[]>(sortMealTypes(recipe.mealTypes));
  const toggle = (t: MealType) => setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : sortMealTypes([...cur, t])));
  const save = async () => { await setMealTypes(db, recipe.id, types); onDone(); };

  return (
    <div className="flex flex-col gap-3">
      <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
        <legend className="mb-1 text-[13px] font-semibold text-muted">Plan this recipe for</legend>
        {MEAL_TYPES.map((t) => (
          <label key={t} className="flex min-h-11 items-center gap-3 text-[15px]">
            <input type="checkbox" checked={types.includes(t)} onChange={() => toggle(t)} className="h-5 w-5 accent-[var(--color-green)]" />
            {MEAL_TYPE_LABEL[t]}
          </label>
        ))}
      </fieldset>
      {types.length === 0 && <p role="alert" className="m-0 text-[13px] text-orange-ink">Pick at least one meal.</p>}
      <Button variant="primary" block disabled={types.length === 0} onClick={save}>Save</Button>
    </div>
  );
}
