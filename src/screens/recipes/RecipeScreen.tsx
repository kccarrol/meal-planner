// Recipe detail (DESIGN §4): summary line; allergen tags; toddler note; ingredients marked from the pantry;
// steps; per-serving nutrition; rating; edit, restore (edited starter), delete (own recipes for good,
// starter recipes restorably) and restore a deleted starter recipe.
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { Banner, BottomSheet, Button, Card, SectionTitle, SegmentedControl, Tag } from '../../components/ui';
import { db } from '../../data/db';
import { todayISO, useIngredients, useSettings } from '../../data/hooks';
import {
  CUISINE_LABEL, deleteRecipe, formatMinutes, isDeleted, isEditedStarter, isRestorable, isSpicy, MEAL_LABEL, nutritionRows, pantryMarks,
  RATING_LABEL, recipeLines, restoreDeletedRecipe, restoreStarter, servingCostCents, setRating, unitPrices, type PantryMark
} from '../../data/recipes';
import { ALLERGEN_LABEL } from '../../data/setup';
import type { Rating } from '../../data/schema';
import { formatCents } from '../../domain/money';
import { packRecipes } from '../../data/share';
import { useShare } from '../../components/useShare';
import { hazardsForAge, recipeFacts } from '../../domain/nutrition';

const RATINGS: Rating['rating'][] = ['fav', 'neutral', 'dislike'];

export function RecipeScreen() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const ings = useIngredients();
  const settings = useSettings();
  const data = useLiveQuery(async () => {
    const [recipe, lines, rating, prices, lots] = await Promise.all([
      db.recipes.get(id), recipeLines(db, id), db.ratings.get(id),
      db.prices.toArray(), db.inventoryLots.toArray()
    ]);
    return { recipe: recipe ?? null, lines, rating, prices, lots };
  }, [id]);
  const [confirm, setConfirm] = useState<'restore' | 'delete' | null>(null);
  const sharing = useShare();
  const state = useLocation().state as unknown;
  const today = todayISO();

  const view = useMemo(() => {
    if (!data?.recipe || !ings) return undefined;
    const { recipe, lines } = data;
    const facts = recipeFacts(recipe, lines, ings.byId);
    const kids = (settings?.kids ?? []).filter((k) => k.includeInPlans);
    const hazards = kids.flatMap((k) => hazardsForAge(facts, ings.byId, k.ageYears))
      .filter((h, i, all) => all.findIndex((x) => x.ingredientId === h.ingredientId) === i);
    return {
      recipe, lines, facts, hazards, kids,
      cost: servingCostCents(recipe, lines, ings.byId, unitPrices(data.prices)),
      marks: pantryMarks(data.lots, today, settings?.expiringSoonDays ?? 3)
    };
  }, [data, ings, settings, today]);

  if (data === undefined || !ings) return null;
  if (!data.recipe || !view) {
    return (
      <>
        <BackLink />
        <EmptyState title="Recipe not found">It may have been deleted.</EmptyState>
      </>
    );
  }
  const { recipe: r, lines, facts, hazards, kids, cost, marks } = view;
  const kcal = Math.round(facts.perServing.kcal);
  const summary = [`Serves ${r.servings}`, `${formatMinutes(r.activeMin)} hands-on`, ...(r.totalMin > r.activeMin ? [`${formatMinutes(r.totalMin)} total`] : []), `${kcal} cal a serving`];
  const toddlerNotes = [
    ...(r.toddlerPrepNote ? [r.toddlerPrepNote] : []),
    ...hazards.map((h) => {
      const name = ings.byId.get(h.ingredientId)?.name ?? 'one ingredient';
      const what = h.note ?? (h.level === 'avoid' ? 'leave it out of the child’s portion' : 'prepare it safely for small children');
      return `${name[0]!.toUpperCase()}${name.slice(1)}: ${what.replace(/\.$/, '')}.`;
    }),
    ...(isSpicy(r) ? ['Set aside the child’s portion before adding any heat.'] : [])
  ];
  const kidWord = kids.length === 1 ? `the ${kids[0]!.ageYears}-year-old` : 'the kids';

  async function doConfirm() {
    if (confirm === 'restore') await restoreStarter(db, r.id);
    if (confirm === 'delete') { await deleteRecipe(db, r.id, today); nav('/recipes', { replace: true }); return; }
    setConfirm(null);
  }

  return (
    <>
      <BackLink />
      <header className="mb-3 flex flex-col gap-1">
        <h1 className="m-0 font-display text-[28px] font-bold leading-tight">{r.title}</h1>
        <p className="m-0 text-[14px] text-muted">{summary.join(' · ')}</p>
      </header>

      <div className="flex flex-col gap-3">
        {isDeleted(r) && (
          <Banner tone="orange" title="Deleted" action={<Button onClick={() => void restoreDeletedRecipe(db, r.id)}>Restore</Button>}>
            It’s hidden from your recipes and won’t be planned.
          </Banner>
        )}
        <Card className="flex items-center justify-between gap-3 px-4 py-3">
          <span className="flex flex-col">
            <span className="text-[13px] text-muted">Food cost</span>
            <span className="text-[22px] font-bold tabular-nums" data-testid="serving-cost">{formatCents(cost)}<span className="text-[14px] font-medium text-muted"> a serving</span></span>
          </span>
          <span className="text-right text-[13px] text-muted">{formatCents(cost * r.servings)} for all {r.servings}<br />at estimated prices</span>
        </Card>

        <div className="flex flex-wrap gap-1.5" aria-label="About this recipe">
          {r.mealTypes.map((m) => <Tag key={m}>{MEAL_LABEL[m]}</Tag>)}
          {r.cuisine && r.cuisine !== 'other' && <Tag>{CUISINE_LABEL[r.cuisine]}</Tag>}
          {facts.nutFree && <Tag tone="info">Nut-free</Tag>}
          {facts.allergens.map((a) => (
            <Tag key={a} tone={settings?.allergies.includes(a) ? 'orange' : 'plain'}>Contains {ALLERGEN_LABEL[a].toLowerCase()}</Tag>
          ))}
          {r.packable && <Tag>Packs for lunch</Tag>}
          {r.freezable && <Tag>Freezes well</Tag>}
          {isSpicy(r) && <Tag>Spicy</Tag>}
        </div>

        {!facts.verified && (
          <Banner tone="orange" title="Not checked for nuts">
            Some ingredients aren’t in the food list, so allergens can’t be checked. It won’t be used for daycare lunch.
          </Banner>
        )}
        {kids.length > 0 && toddlerNotes.length > 0 && (
          <Banner tone="info" title={`For ${kidWord}`}>
            {toddlerNotes.map((t) => <span key={t} className="block">{t}</span>)}
          </Banner>
        )}

        <div className="flex flex-col gap-1">
          <span className="text-[13px] font-semibold text-muted">How do you like it?</span>
          <SegmentedControl label="How do you like it?" value={data.rating?.rating ?? 'neutral'} onChange={(v) => void setRating(db, r.id, v)}
            options={RATINGS.map((x) => ({ value: x, label: RATING_LABEL[x] }))} />
          {data.rating?.rating === 'dislike' && <span className="text-[13px] text-muted">The planner won’t pick this.</span>}
          {data.rating?.rating === 'fav' && <span className="text-[13px] text-muted">The planner picks this a little more often.</span>}
        </div>
      </div>

      <SectionTitle>Ingredients</SectionTitle>
      <Card className="divide-y divide-line-soft">
        {lines.map((l) => {
          const ing = l.ingredientId ? ings.byId.get(l.ingredientId) : undefined;
          return (
            <div key={l.id} className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2">
              <span className="text-[15px]">{l.rawText}</span>
              {!ing ? <Tag tone="orange">Not in food list</Tag> : <MarkTag mark={marks.get(ing.id) ?? null} />}
            </div>
          );
        })}
      </Card>

      <SectionTitle>Steps</SectionTitle>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {r.steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-tint text-[13px] font-bold text-brand-ink">{i + 1}</span>
            <span className="pt-0.5 text-[15px] leading-relaxed">{s}</span>
          </li>
        ))}
      </ol>

      <SectionTitle>Per serving</SectionTitle>
      <Card className="grid grid-cols-2 gap-x-4 gap-y-1.5 px-4 py-3 text-[14px]">
        <span className="text-muted">Calories</span><span className="text-right font-semibold tabular-nums">{kcal}</span>
        {nutritionRows(facts.perServing).map(([k, v]) => (
          <span key={k} className="contents"><span className="text-muted">{k}</span><span className="text-right font-semibold tabular-nums">{v}</span></span>
        ))}
      </Card>

      <p className="mb-3 mt-5 text-[13px] text-muted">
        {r.source === 'starter' ? 'Starter recipe. Editing it saves your own copy.' : isEditedStarter(r) ? 'Your version of a starter recipe.'
          : r.source === 'import' ? <>Imported{hostOf(r.sourceUrl) ? <> from <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-brand-text">{hostOf(r.sourceUrl)}</a></> : ''}, for your own use.</>
          : 'Your recipe.'}
        {r.leftoverShelfLifeDays ? ` Leftovers keep ${r.leftoverShelfLifeDays} days in the fridge.` : ''}
      </p>
      {!isDeleted(r) && (
        <div className="flex flex-col gap-2">
          <Button block disabled={sharing.busy} onClick={() => void sharing.share(() => packRecipes(db, [r.id]))}>Share recipe</Button>
          {sharing.note && <p role="status" className="m-0 text-[13px] text-muted">{sharing.note}</p>}
          <Button block onClick={() => nav(`/recipes/${encodeURIComponent(r.id)}/edit`, { state })}>Edit recipe</Button>
          {isEditedStarter(r) && <Button variant="quiet" onClick={() => setConfirm('restore')}>Restore the original</Button>}
          <Button variant="danger" onClick={() => setConfirm('delete')}>Delete recipe</Button>
        </div>
      )}

      <BottomSheet open={confirm !== null} onClose={() => setConfirm(null)}
        title={confirm === 'delete' ? 'Delete this recipe?' : 'Restore the original?'}
        footer={
          <div className="flex gap-3">
            <Button className="h-[50px]" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant={confirm === 'delete' ? 'danger' : 'primary'} block onClick={() => void doConfirm()}>
              {confirm === 'delete' ? 'Delete' : 'Restore'}
            </Button>
          </div>
        }>
        <p className="m-0 text-[15px]">
          {confirm === 'delete'
            ? isRestorable(r)
              ? `“${r.title}” will be hidden from your recipes and won’t be planned. You can restore it from “Deleted” at the bottom of the recipe list.`
              : `“${r.title}” and its rating will be removed. This can’t be undone.`
            : 'Your changes to this recipe will be replaced by the version that came with the app. Your rating stays.'}
        </p>
      </BottomSheet>
    </>
  );
}

/** Back to the list with the filters it had (the list passes them in the link's state). */
export function BackLink({ to, label }: { to?: string; label?: string }) {
  const state = useLocation().state as { back?: string } | null;
  const back = to ?? state?.back ?? '/recipes';
  label ??= back.startsWith('/plan') ? '‹ Plan' : back === '/' ? '‹ Today' : '‹ Recipes';
  return <Link to={back} className="mb-2 inline-flex min-h-11 items-center text-[15px] font-semibold text-brand-text no-underline">{label}</Link>;
}

function MarkTag({ mark }: { mark: PantryMark }) {
  if (!mark) return null;
  if (mark.kind === 'have') return <Tag tone="brand">In pantry</Tag>;
  if (mark.kind === 'low') return <Tag>Running low</Tag>;
  return <Tag tone="orange">{mark.days < 0 ? 'Past its date' : mark.days === 0 ? 'Use today' : 'Use soon'}</Tag>;
}

function hostOf(url?: string): string | undefined {
  if (!url) return undefined;
  try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.hostname.replace(/^www\./, '') : undefined; } catch { return undefined; }
}
