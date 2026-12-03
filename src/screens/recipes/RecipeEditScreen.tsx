// New / edit recipe (M4). Ingredients are typed one per line and checked against the food list as you type;
// the cost, calories and allergens shown are computed from those lines, exactly as they'll be saved.
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Banner, Button, Card, Chip, SectionTitle, Switch, TextArea, TextField } from '../../components/ui';
import { db } from '../../data/db';
import { useIngredients } from '../../data/hooks';
import {
  checkLines, CUISINE_LABEL, CUISINES, draftErrors, draftFrom, EMPTY_DRAFT, MEAL_LABEL, MEAL_TYPES, recipeFromDraft, saveRecipe,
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
  const loaded = useLiveQuery(async () => {
    const prices = await db.prices.toArray();
    if (!id) return { recipe: null, draft: EMPTY_DRAFT, prices };
    const recipe = await db.recipes.get(id);
    if (!recipe) return { recipe: null, draft: null, prices };
    const lines = (await db.recipeIngredients.where('recipeId').equals(id).toArray())
      .sort((a, b) => Number(a.id.split('-').pop()) - Number(b.id.split('-').pop()));
    return { recipe, draft: draftFrom(recipe, lines), prices };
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
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));

  const draft = toDraft(f);
  const errors = draftErrors(draft);
  const checks = useMemo(() => checkLines(textLines(f.lines), ingredients), [f.lines, ingredients]);
  const preview = useMemo(() => {
    const servings = parseNumber(f.servings);
    if (!servings || servings < 1 || checks.length === 0) return null;
    const { recipe: r, lines } = recipeFromDraft({ ...EMPTY_DRAFT, title: 'x', servings, lines: textLines(f.lines) }, 'preview', ingredients);
    return { facts: recipeFacts(r, lines, byId), cost: servingCostCents(r, lines, byId, unitPrices(prices)) };
  }, [f.servings, f.lines, checks.length, ingredients, byId, prices]);

  async function save() {
    if (errors.length) { setShowErrors(true); return; }
    setSaving(true);
    const savedId = await saveRecipe(db, draft, recipe?.id);
    nav(`/recipes/${encodeURIComponent(savedId)}`, { replace: true, state });
  }

  const toggleMeal = (m: RecipeDraft['mealTypes'][number]) =>
    set({ mealTypes: f.mealTypes.includes(m) ? f.mealTypes.filter((x) => x !== m) : [...f.mealTypes, m] });

  return (
    <>
      <BackLink to={recipe ? `/recipes/${encodeURIComponent(recipe.id)}` : undefined} label={recipe ? '‹ Back' : '‹ Recipes'} />
      <ScreenHeader eyebrow={recipe ? 'Edit recipe' : 'New recipe'} title={f.title.trim() || (recipe ? recipe.title : 'New recipe')} />
      <div className="flex flex-col gap-4">
        {recipe?.source === 'starter' && (
          <Banner tone="blue" title="This becomes your own copy">App updates won’t change it, and you can restore the original from the recipe page.</Banner>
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
            className="min-h-11 rounded-xl border border-control bg-surface px-2 text-[16px] font-normal text-ink">
            {CUISINES.map((c) => <option key={c} value={c}>{CUISINE_LABEL[c]}</option>)}
          </select>
        </label>

        <TextArea label="Ingredients" hint="One per line, with an amount: “2 cups rolled oats”, “1 lb ground turkey”." rows={7}
          value={f.lines} onChange={(e) => set({ lines: e.target.value })} />
        {checks.length > 0 && <LineChecks checks={checks} />}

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
        <div className="flex gap-3 pt-1">
          <Button className="h-[50px]" onClick={() => nav(-1)}>Cancel</Button>
          <Button variant="primary" block disabled={saving} onClick={() => void save()}>Save recipe</Button>
        </div>
      </div>
    </>
  );
}

const ISSUE_TEXT = {
  unmatched: 'Not in the food list. Try a simpler name.',
  unit: 'Amount not understood. Try cups, tbsp, oz, lb or a count.',
  noQty: 'Add an amount.'
} as const;

function LineChecks({ checks }: { checks: LineCheck[] }) {
  const bad = checks.filter((c) => c.issue).length;
  return (
    <section aria-label="Ingredient check" className="-mt-2 flex flex-col gap-1">
      <span className={`text-[13px] font-semibold ${bad ? 'text-orange-ink' : 'text-green-text'}`}>
        {bad ? `${bad} of ${checks.length} need a look` : `All ${checks.length} found`}
      </span>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[13px]">
        {checks.map((c, i) => (
          <li key={i} className="flex gap-1.5">
            <span aria-hidden className={c.issue ? 'text-orange-ink' : 'text-green-text'}>{c.issue ? '!' : '✓'}</span>
            <span className={c.issue ? 'text-orange-ink' : 'text-muted'}>
              {c.raw}{c.issue ? ` — ${ISSUE_TEXT[c.issue]}` : c.ingredient ? ` → ${c.ingredient.name}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
