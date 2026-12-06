// The sheets a planned meal opens: its details (Swap · Keep this · Recipe), and the Swap list of other meals that fit.
import { useEffect, useState } from 'react';
import { Banner, BottomSheet, Button, ChoiceCard, LinkButton, Tag } from '../../components/ui';
import { db } from '../../data/db';
import type { ISODate, PlannedMeal, Recipe, Settings, WeekPrefs } from '../../data/schema';
import { formatCents } from '../../domain/money';
import { swapChoices } from '../../planner/edits';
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

export function MealSheet({ meal, recipe, source, names, eatSoon, onClose, onSwap, onKeep }: {
  meal?: PlannedMeal; recipe?: Recipe;
  /** When to eat it, if its food goes off before the week ends ("Eat in the first 3 days: salmon"). */
  eatSoon?: string;
  /** The meal these are leftovers of, if they are. */
  source?: PlannedMeal;
  names: Map<string, string>;
  onClose: () => void; onSwap: () => void; onKeep: (v: boolean) => void;
}) {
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
          <p className="m-0 text-muted">{slotLabel(meal)}{source ? ` · leftovers of the ${slotLabel(source).toLowerCase()}` : ''}</p>
          {eatSoon && <Banner tone="orange" title="Eat this one sooner">{eatSoon}.</Banner>}
          <p className="m-0">{sentence(meal.explanation)}</p>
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
                <span className="flex flex-wrap gap-1.5"><PriceTag cents={Math.round(c.cashDeltaCents)} /></span>
                <span className="text-[13px] text-muted">{sentence(c.meal.explanation)}</span>
              </ChoiceCard>
            ))}
          </div>
        )}
    </BottomSheet>
  );
}

/** How a swap changes the week's shopping bill. */
function PriceTag({ cents }: { cents: number }) {
  if (cents <= -1) return <Tag tone="brand">Saves {formatCents(-cents)}</Tag>;
  if (cents >= 1) return <Tag tone="orange">Costs {formatCents(cents)} more</Tag>;
  return <Tag>Same price</Tag>;
}
