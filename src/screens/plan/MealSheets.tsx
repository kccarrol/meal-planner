// The sheets a planned meal opens: its details (Swap · Keep this · Recipe), and the Swap list of other meals that fit.
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Banner, BottomSheet, Button, ChoiceCard, LinkButton, Tag } from '../../components/ui';
import { db } from '../../data/db';
import type { ISODate, PlannedMeal, Recipe, Settings, WeekPrefs } from '../../data/schema';
import { dayName } from '../../domain/dates';
import { formatCents } from '../../domain/money';
import { useIngredients } from '../../data/hooks';
import { lineSwapChoices, swapChoices } from '../../planner/edits';
import type { LineSwapChoices } from '../../planner/explain';
import type { SwapOption } from '../../planner/engine';
import { isSettled } from '../../planner/week';
import { guestNames } from '../../planner/weekPrefs';
import { sentence, servingsText, slotLabel } from '../mealText';

/** Who's who, for "Who eats what": the household's own names where they gave them. */
export function personNames(s: Settings, week?: WeekPrefs): Map<string, string> {
  return new Map([
    ...s.adults.map((a, i): [string, string] => [a.id, a.name || `Adult ${i + 1}`]),
    ...s.kids.map((k): [string, string] => [k.id, k.name || `the ${k.ageYears}-year-old`]),
    ...guestNames(week)
  ]);
}

export function MealSheet({ meal, recipe, source, names, onClose, onSwap, onKeep, onChangeSide }: {
  meal?: PlannedMeal; recipe?: Recipe;
  /** The meal these are leftovers of, if they are. */
  source?: PlannedMeal;
  names: Map<string, string>;
  onClose: () => void; onSwap: () => void; onKeep: (v: boolean) => void;
  /** Change the vegetable or fruit of an "or any …" line (meals cooked here, not yet made). */
  onChangeSide: () => void;
}) {
  const ings = useIngredients();
  const lines = useLiveQuery(async () => (meal?.recipeId ? db.recipeIngredients.where('recipeId').equals(meal.recipeId).toArray() : []), [meal?.recipeId]);
  const sides = (meal?.kind === 'recipe' ? meal.swaps ?? [] : []).map((x) => ({
    ...x,
    label: lines?.find((l) => l.id === x.lineId)?.swap === 'fruit' ? 'Fruit' : 'Vegetable',
    name: ings?.byId.get(x.ingredientId)?.name ?? '…'
  }));
  return (
    <BottomSheet open={!!meal} onClose={onClose} title={recipe?.title ?? 'Meal'}
      footer={meal && (
        <div className="grid grid-cols-3 gap-2">
          <Button onClick={onSwap} disabled={isSettled(meal)}>Swap</Button>
          <Button variant={meal.locked ? 'primary' : 'secondary'} aria-pressed={meal.locked} disabled={isSettled(meal)} onClick={() => onKeep(!meal.locked)}>
            {meal.locked ? '✓ Kept' : 'Keep this'}
          </Button>
          <LinkButton to={`/recipes/${encodeURIComponent(meal.recipeId ?? '')}`} state={{ back: '/plan' }}>Recipe</LinkButton>
        </div>
      )}>
      {meal && (
        <div className="flex flex-col gap-3 text-[15px]">
          <p className="m-0 text-muted">{dayName(meal.date)} · {slotLabel(meal)}{source ? ` · leftovers from ${dayName(source.date)}’s ${slotLabel(source).toLowerCase()}` : ''}</p>
          <p className="m-0">{sentence(meal.explanation)}</p>
          {sides.map((x) => (
            <div key={x.lineId} className="flex min-h-11 items-center justify-between gap-3">
              <span className="flex flex-col">
                <span className="text-[13px] font-semibold text-muted">{x.label}</span>
                <span>{x.name[0]!.toUpperCase() + x.name.slice(1)}{x.chosen ? '' : <span className="text-muted"> · planner’s pick</span>}</span>
              </span>
              <Button className="!px-4" disabled={isSettled(meal)} onClick={onChangeSide} aria-label={`Change the ${x.label.toLowerCase()}`}>Change</Button>
            </div>
          ))}
          <div>
            <h3 className="m-0 mb-1 text-[13px] font-semibold text-muted">Who eats what</h3>
            <ul className="m-0 list-none p-0">
              {meal.portions.map((p) => (
                <li key={p.personId} className="flex justify-between py-0.5"><span>{names.get(p.personId) ?? 'Someone'}</span><span className="tabular-nums">{servingsText(p.servings)}</span></li>
              ))}
            </ul>
          </div>
          {meal.prepNotes?.length ? (
            <Banner tone="info" title="For the little one">{meal.prepNotes.join(' ')}</Banner>
          ) : null}
          {meal.locked && <p className="m-0 text-[13px] text-muted">Kept: Shuffle the rest won’t change it.</p>}
        </div>
      )}
    </BottomSheet>
  );
}

export function SwapSheet({ planId, meal, recipes, today, onClose, onPick }: {
  planId: string; meal?: PlannedMeal; recipes: Map<string, Recipe>; today: ISODate; onClose: () => void; onPick: (o: SwapOption) => void;
}) {
  const [choices, setChoices] = useState<SwapOption[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    setChoices(null);
    setPicked(null);
    if (!meal) return;
    let live = true;
    // let the sheet open before the work starts
    const t = setTimeout(() => { void swapChoices(db, planId, meal.slotKey, today).then((c) => { if (live) setChoices(c); }); }, 30);
    return () => { live = false; clearTimeout(t); };
  }, [planId, meal, today]);
  const choice = picked !== null ? choices?.[picked] : undefined;
  return (
    <BottomSheet open={!!meal} onClose={onClose} title={`Swap ${meal ? slotLabel(meal).toLowerCase() : 'meal'}`}
      footer={<Button variant="primary" block disabled={!choice} onClick={() => choice && onPick(choice)}>Use this meal</Button>}>
      {!choices ? <p role="status" className="m-0 py-4 text-muted">Finding other meals…</p>
        : choices.length === 0 ? <p className="m-0 py-4 text-muted">No other meal fits here without breaking a rule.</p>
        : (
          <div role="radiogroup" aria-label="Other meals" className="flex flex-col gap-2">
            {choices.map((c, i) => (
              <ChoiceCard key={i} checked={picked === i} onClick={() => setPicked(i)}
                label={`${recipes.get(c.recipeId)?.title ?? c.recipeId}${c.option.type === 'leftover' ? ' (leftovers)' : ''}`}>
                <span className="flex flex-wrap gap-1.5"><PriceTag cents={Math.round(c.cashDeltaCents)} /><Tag>{c.health}</Tag></span>
                <span className="text-[13px] text-muted">{sentence(c.meal.explanation)}</span>
              </ChoiceCard>
            ))}
          </div>
        )}
    </BottomSheet>
  );
}

/**
 * Change the vegetable or fruit of a meal's "or any …" lines: what's in the pantry is marked, and each choice is
 * priced against the week. "Let the planner pick" hands a chosen one back.
 */
export function SideSheet({ planId, meal, today, onClose, onPick }: {
  planId: string; meal?: PlannedMeal; today: ISODate; onClose: () => void;
  onPick: (lineId: string, ingredientId: string | null) => void;
}) {
  const [lines, setLines] = useState<LineSwapChoices[] | null>(null);
  const [picked, setPicked] = useState<{ lineId: string; ingredientId: string | null } | null>(null);
  useEffect(() => {
    setLines(null);
    setPicked(null);
    if (!meal) return;
    let live = true;
    const t = setTimeout(() => { void lineSwapChoices(db, planId, meal.id, today).then((c) => { if (live) setLines(c); }); }, 30);
    return () => { live = false; clearTimeout(t); };
  }, [planId, meal, today]);
  const kind = lines?.length === 1 ? (lines[0]!.group === 'fruit' ? 'fruit' : 'vegetable') : 'vegetable or fruit';
  const isCurrent = (l: LineSwapChoices, id: string | null) => (id === null ? !l.chosen : l.chosen && l.currentId === id);
  const changed = picked && lines?.some((l) => l.lineId === picked.lineId && !isCurrent(l, picked.ingredientId));
  return (
    <BottomSheet open={!!meal} onClose={onClose} title={`Change the ${kind}`}
      footer={<Button variant="primary" block disabled={!changed} onClick={() => picked && onPick(picked.lineId, picked.ingredientId)}>Use this</Button>}>
      {!lines ? <p role="status" className="m-0 py-4 text-muted">Pricing the choices…</p>
        : lines.length === 0 ? <p className="m-0 py-4 text-muted">This meal has nothing to change.</p>
        : lines.map((l) => {
          const sel = (id: string | null) => (picked && picked.lineId === l.lineId ? picked.ingredientId === id : isCurrent(l, id));
          return (
            <div key={l.lineId} role="radiogroup" aria-label={l.rawText} className="flex flex-col gap-2">
              {lines.length > 1 && <h3 className="m-0 mt-2 text-[13px] font-semibold text-muted">{l.rawText}</h3>}
              <ChoiceCard checked={sel(null)} onClick={() => setPicked({ lineId: l.lineId, ingredientId: null })} label="Let the planner pick">
                <span className="text-[13px] text-muted">Something you have first, otherwise a good buy that week.</span>
              </ChoiceCard>
              {l.options.map((o) => (
                <ChoiceCard key={o.ingredientId} checked={sel(o.ingredientId)} onClick={() => setPicked({ lineId: l.lineId, ingredientId: o.ingredientId })}
                  label={o.name[0]!.toUpperCase() + o.name.slice(1)}>
                  <span className="flex flex-wrap gap-1.5">
                    {o.ingredientId === l.currentId ? <Tag tone="info">In the plan now</Tag> : <PriceTag cents={Math.round(o.cashDeltaCents)} />}
                    {o.have && <Tag tone="brand">You have it</Tag>}
                  </span>
                </ChoiceCard>
              ))}
            </div>
          );
        })}
    </BottomSheet>
  );
}

/** How a swap changes the week's shopping bill. */
function PriceTag({ cents }: { cents: number }) {
  if (cents <= -1) return <Tag tone="brand">Saves {formatCents(-cents)}</Tag>;
  if (cents >= 1) return <Tag tone="orange">Costs {formatCents(cents)} more</Tag>;
  return <Tag>Same price</Tag>;
}
