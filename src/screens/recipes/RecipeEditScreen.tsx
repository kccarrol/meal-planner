// New / edit recipe (M4). Ingredients are typed one per line and checked against the food list as you type;
// the cost, calories and allergens shown are computed from those lines, exactly as they'll be saved.
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Banner, BottomSheet, Button, Card, Chip, SectionTitle, Switch, TextArea, TextField, useBusy } from '../../components/ui';
import { db } from '../../data/db';
import { searchIngredients, useIngredients } from '../../data/hooks';
import {
  checkLines, CUISINE_LABEL, CUISINES, draftErrors, draftFrom, EMPTY_DRAFT, MEAL_LABEL, MEAL_TYPES, recipeFromDraft, recipeLines, saveRecipe,
  servingCostCents, textLines, unitPrices, type Cuisine, type LineCheck, type RecipeDraft
} from '../../data/recipes';
import { ALLERGEN_LABEL } from '../../data/setup';
import type { Ingredient, Price, Recipe } from '../../data/schema';
import { formatCents } from '../../domain/money';
import { parseNumber } from '../../domain/parse';
import { recipeFacts } from '../../domain/nutrition';
import { BackLink } from './RecipeScreen';

export function RecipeEditScreen() {
  const { id } = useParams();
  const ings = useIngredients();
  const imported = (useLocation().state as { draft?: RecipeDraft } | null)?.draft;
  const loaded = useLiveQuery(async () => {
    const prices = await db.prices.toArray();
    if (!id) return { recipe: null, draft: imported ?? EMPTY_DRAFT, prices };
    const recipe = await db.recipes.get(id);
    if (!recipe) return { recipe: null, draft: null, prices };
    return { recipe, draft: draftFrom(recipe, await recipeLines(db, id), await db.ingredients.toArray()), prices };
  }, [id]);
  if (!loaded || !ings) return null;
  if (!loaded.draft) return <><BackLink /><p>Recipe not found.</p></>;
  // Load once, then edit freely: live updates to the stored recipe shouldn't reset the form.
  return <Editor key={id ?? 'new'} recipe={loaded.recipe} initial={loaded.draft} ingredients={ings.list} byId={ings.byId} prices={loaded.prices} />;
}

interface Form {
  title: string; mealTypes: RecipeDraft['mealTypes']; servings: string; activeMin: string; totalMin: string; cuisine: Cuisine;
  packable: boolean; freezable: boolean; spicy: boolean; leftoverDays: string; toddlerNote: string; lines: string; steps: string;
}

const toForm = (d: RecipeDraft): Form => ({
  title: d.title, mealTypes: d.mealTypes, servings: String(d.servings), activeMin: String(d.activeMin), totalMin: String(d.totalMin),
  cuisine: d.cuisine, packable: d.packable, freezable: d.freezable, spicy: d.spicy, leftoverDays: String(d.leftoverShelfLifeDays),
  toddlerNote: d.toddlerPrepNote, lines: d.lines.join('\n'), steps: d.steps.join('\n')
});

const toDraft = (f: Form): RecipeDraft => ({
  title: f.title, mealTypes: f.mealTypes, servings: parseNumber(f.servings) ?? NaN, activeMin: parseNumber(f.activeMin) ?? NaN,
  totalMin: parseNumber(f.totalMin) ?? NaN, cuisine: f.cuisine, packable: f.packable, freezable: f.freezable, spicy: f.spicy,
  leftoverShelfLifeDays: parseNumber(f.leftoverDays) ?? 4, toddlerPrepNote: f.toddlerNote, lines: textLines(f.lines), steps: textLines(f.steps)
});

function Editor({ recipe, initial, ingredients, byId, prices }: {
  recipe: Recipe | null; initial: RecipeDraft; ingredients: Ingredient[]; byId: Map<string, Ingredient>; prices: Price[];
}) {
  const nav = useNavigate();
  const state = useLocation().state as unknown;
  const [f, setF] = useState<Form>(() => toForm(initial));
  const [picked, setPicked] = useState<Record<string, string>>(initial.picked ?? {});
  const [pickFor, setPickFor] = useState<string | null>(null);
  const isImport = !recipe && initial.source === 'import';
  const [showErrors, setShowErrors] = useState(false);
  const { busy: saving, error: saveError, run } = useBusy();
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));

  const draft: RecipeDraft = {
    ...toDraft(f), picked,
    ...(initial.source ? { source: initial.source } : {}), ...(initial.sourceUrl ? { sourceUrl: initial.sourceUrl } : {})
  };
  const errors = draftErrors(draft);
  const checks = useMemo(() => checkLines(textLines(f.lines), ingredients, picked), [f.lines, ingredients, picked]);
  const preview = useMemo(() => {
    const servings = parseNumber(f.servings);
    if (!servings || servings < 1 || checks.length === 0) return null;
    const { recipe: r, lines } = recipeFromDraft({ ...EMPTY_DRAFT, title: 'x', servings, lines: textLines(f.lines), picked }, 'preview', ingredients);
    return { facts: recipeFacts(r, lines, byId), cost: servingCostCents(r, lines, byId, unitPrices(prices)) };
  }, [f.servings, f.lines, checks.length, ingredients, byId, prices, picked]);

  function save() {
    if (errors.length) { setShowErrors(true); return; }
    void run('Saving', async () => {
      const savedId = await saveRecipe(db, draft, recipe?.id);
      nav(`/recipes/${encodeURIComponent(savedId)}`, { replace: true, state });
    });
  }

  const toggleMeal = (m: RecipeDraft['mealTypes'][number]) =>
    set({ mealTypes: f.mealTypes.includes(m) ? f.mealTypes.filter((x) => x !== m) : [...f.mealTypes, m] });

  return (
    <>
      <BackLink to={recipe ? `/recipes/${encodeURIComponent(recipe.id)}` : isImport ? '/recipes/import' : undefined} label={recipe ? '‹ Back' : isImport ? '‹ Import' : '‹ Recipes'} />
      <ScreenHeader eyebrow={recipe ? 'Edit recipe' : isImport ? 'Check the import' : 'New recipe'} title={f.title.trim() || (recipe ? recipe.title : 'New recipe')} />
      <div className="flex flex-col gap-4">
        {isImport && (
          <Banner tone="info" title="Check it over before saving">
            Guesses are filled in for meals, times and cuisine. {checks.some((c) => c.issue === 'unmatched')
              ? 'Ingredients marked ! aren’t in the food list yet: tap “Pick” to say what each one is. Until then the recipe isn’t checked for nuts and won’t be planned for daycare lunches.'
              : 'Every ingredient was found in the food list.'}
          </Banner>
        )}
        {recipe?.source === 'starter' && (
          <Banner tone="info" title="This becomes your own copy">App updates won’t change it, and you can restore the original from the recipe page.</Banner>
        )}
        <TextField label="Name" value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Chicken rice bowls" />

        <div role="group" aria-label="Meals" className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-muted">Good for</span>
          <div className="flex flex-wrap gap-2">
            {MEAL_TYPES.map((m) => <Chip key={m} selected={f.mealTypes.includes(m)} onToggle={() => toggleMeal(m)}>{MEAL_LABEL[m]}</Chip>)}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <TextField label="Serves" inputMode="numeric" value={f.servings} onChange={(e) => set({ servings: e.target.value })} />
          <TextField label="Hands-on min" inputMode="numeric" value={f.activeMin} onChange={(e) => set({ activeMin: e.target.value })} />
          <TextField label="Total min" inputMode="numeric" value={f.totalMin} onChange={(e) => set({ totalMin: e.target.value })} />
        </div>

        <label className="flex flex-col gap-1 text-[13px] font-semibold text-muted">
          Cuisine
          <select value={f.cuisine} onChange={(e) => set({ cuisine: e.target.value as Cuisine })}
            className="min-h-11 rounded-2xl border border-control bg-surface px-2 text-[16px] font-normal text-ink">
            {CUISINES.map((c) => <option key={c} value={c}>{CUISINE_LABEL[c]}</option>)}
          </select>
        </label>

        <TextArea label="Ingredients" hint="One per line, with an amount: “2 cups rolled oats”, “1 lb ground turkey”. Add “or any vegetable” or “or any fruit” to a side the planner can change each week: “12 oz frozen broccoli, or any vegetable”." rows={7}
          value={f.lines} onChange={(e) => set({ lines: e.target.value })} />
        {checks.length > 0 && <LineChecks checks={checks} picked={picked} onPick={setPickFor} />}

        {preview && (
          <Card className="flex flex-col gap-1 px-4 py-3" >
            <span className="text-[15px] font-semibold" data-testid="recipe-preview">
              About {Math.round(preview.facts.perServing.kcal)} cal · {formatCents(preview.cost)} a serving
            </span>
            <span className="text-[13px] text-muted">
              {!preview.facts.verified ? 'Not checked for nuts until every ingredient is found.'
                : preview.facts.allergens.length ? `Contains ${preview.facts.allergens.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(', ')}.`
                : 'No common allergens.'}
              {preview.facts.verified && preview.facts.nutFree ? ' Nut-free.' : ''}
            </span>
          </Card>
        )}

        <TextArea label="Steps" hint="One step per line." rows={6} value={f.steps} onChange={(e) => set({ steps: e.target.value })} />

        <SectionTitle>For the family</SectionTitle>
        <Card className="flex flex-col divide-y divide-line-soft px-4 py-1">
          <Switch label="Packs well for lunch" hint="Fine cold or at room temperature" checked={f.packable} onChange={(v) => set({ packable: v })} />
          <Switch label="Freezes well" checked={f.freezable} onChange={(v) => set({ freezable: v })} />
          <Switch label="Spicy" hint="The child’s portion is set aside before adding heat" checked={f.spicy} onChange={(v) => set({ spicy: v })} />
        </Card>
        <TextField label="Note for small children (optional)" value={f.toddlerNote} onChange={(e) => set({ toddlerNote: e.target.value })}
          placeholder="e.g. Cut the chicken into small pieces" />
        <div className="w-40">
          <TextField label="Leftovers keep (days)" inputMode="numeric" value={f.leftoverDays} onChange={(e) => set({ leftoverDays: e.target.value })} />
        </div>

        {showErrors && errors.length > 0 && (
          <Banner tone="orange" title="Almost there">{errors.map((e) => <span key={e} className="block">{e}</span>)}</Banner>
        )}
        {saveError && <Banner tone="orange" title="The recipe couldn’t be saved">{saveError}</Banner>}
        <PickSheet line={pickFor} ingredients={ingredients} onClose={() => setPickFor(null)}
          onPick={(ing) => { const raw = pickFor!; setPickFor(null); setPicked((p) => ({ ...p, [raw]: ing.id })); }} />
        <div className="flex gap-3 pt-1">
          <Button className="h-[50px]" onClick={() => nav(-1)}>Cancel</Button>
          <Button variant="primary" block disabled={!!saving} onClick={save}>Save recipe</Button>
        </div>
      </div>
    </>
  );
}

const ISSUE_TEXT = {
  unmatched: 'Not in the food list. Pick what it is, or try a simpler name.',
  unit: 'Amount not understood. Try cups, tbsp, oz, lb or a count.',
  noQty: 'Add an amount.'
} as const;

function LineChecks({ checks, picked, onPick }: { checks: LineCheck[]; picked: Record<string, string>; onPick: (raw: string) => void }) {
  const bad = checks.filter((c) => c.issue).length;
  return (
    <section aria-label="Ingredient check" className="-mt-2 flex flex-col gap-1">
      <span className={`text-[13px] font-semibold ${bad ? 'text-orange-ink' : 'text-brand-text'}`}>
        {bad ? `${bad} of ${checks.length} need a look` : `All ${checks.length} found`}
      </span>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[13px]">
        {checks.map((c, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <span aria-hidden className={c.issue ? 'text-orange-ink' : 'text-brand-text'}>{c.issue ? '!' : '✓'}</span>
            <span className={`flex-1 ${c.issue ? 'text-orange-ink' : 'text-muted'}`}>
              {c.raw}{c.issue ? ` — ${ISSUE_TEXT[c.issue]}` : c.ingredient ? ` → ${c.ingredient.name}` : ''}
            </span>
            {(c.issue === 'unmatched' || picked[c.raw]) && (
              <Button variant="quiet" className="!min-h-9 shrink-0 !px-2 text-[13px]" aria-label={`${picked[c.raw] ? 'Change' : 'Pick'} the ingredient for ${c.raw}`}
                onClick={() => onPick(c.raw)}>{picked[c.raw] ? 'Change' : 'Pick'}</Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Say what an unrecognized line is: search the food list and pick one. */
function PickSheet({ line, ingredients, onClose, onPick }: { line: string | null; ingredients: Ingredient[]; onClose: () => void; onPick: (i: Ingredient) => void }) {
  const [q, setQ] = useState('');
  const results = useMemo(() => searchIngredients(q, ingredients, 8), [q, ingredients]);
  return (
    <BottomSheet open={!!line} onClose={() => { setQ(''); onClose(); }} title="What is it?">
      <div className="flex flex-col gap-3 pb-2">
        <p className="m-0 text-sm text-muted">“{line}”</p>
        <TextField label="Search the food list" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. chicken thighs" />
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Matches">
          {results.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => { setQ(''); onPick(i); }}
                className="flex min-h-12 w-full items-center rounded-2xl border border-line bg-surface px-4 text-left text-[15px] font-semibold text-ink">{i.name}</button>
            </li>
          ))}
        </ul>
        {q.trim() && !results.length && <p className="m-0 text-[13px] text-muted">Nothing called that. Try a simpler word.</p>}
      </div>
    </BottomSheet>
  );
}
