// Week plan (DESIGN §4, M5b): one money number, a day card per day, and each meal's Swap · Keep this · Recipe.
// "Shuffle the rest" re-plans around kept meals; "Looks good" makes it the week's plan. Sunday prep is a view of it.
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { ArrowRightIcon, ShuffleIcon } from '../../components/icons';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Banner, Button, Card, LinkButton, SectionTitle, StickyBar, Switch, useBusy } from '../../components/ui';
import { db } from '../../data/db';
import { todayISO, useSettings } from '../../data/hooks';
import type { ISODate, PlannedMeal, PlanTotals, Recipe, Settings } from '../../data/schema';
import { weekdayOf } from '../../domain/dates';
import { healthWord } from '../../domain/health';
import { formatCents } from '../../domain/money';
import { acceptPlan, chooseLineSwap, setKept, setTightWeek, shuffleRest, swapMeal } from '../../planner/edits';
import type { LunchOverride } from '../../planner/engine';
import { generatePlan, nextPlanStart, plansAround, type PlanRecords } from '../../planner/plans';
import { dayList, sundayPreps } from '../../planner/prep';
import { changeLunches } from '../../planner/week';
import { planLastDay } from '../../planner/weekPrefs';
import { fmtDate, mealOrder, servingsText } from '../mealText';
import { DayCard } from './DayCard';
import { MealList } from './MealList';
import { MealSheet, personNames, SideSheet, SwapSheet } from './MealSheets';

export function PlanScreen() {
  const settings = useSettings();
  const nav = useNavigate();
  const today = todayISO();
  const around = useLiveQuery(() => plansAround(db, today), [today]);
  const current = around ? (around.now ?? around.upcoming ?? null) : undefined;
  const newStart = nextPlanStart(today, settings?.shoppingDay ?? 'sat', around?.latest);
  const recipes = useLiveQuery(async () => new Map((await db.recipes.toArray()).map((r) => [r.id, r])));
  const { busy, error, run } = useBusy();

  if (settings === undefined || current === undefined || !recipes) return null;
  if (settings === null) {
    return (
      <>
        <ScreenHeader title="Week plan" />
        <EmptyState title="Set up first">Finish setup so the planner knows who’s eating.</EmptyState>
      </>
    );
  }

  if (!current) {
    return (
      <>
        <ScreenHeader eyebrow={`From ${fmtDate(newStart)}`} title="Week plan" action={busy ? undefined : <NewPlanLink />} />
        {busy ? <Making /> : (
          <EmptyState title="No plan yet">
            <p className="m-0 mb-3">A few quick questions about this week (who’s home, nights out, dishes you want), then the planner picks the rest from your recipes, using what you have first and spending as little as it can.</p>
            <div className="flex flex-col gap-2">
              <LinkButton to="/plan/new" variant="primary" block>Plan the week from {fmtDate(newStart)}</LinkButton>
              <Button block onClick={() => void run('Making your plan', () => generatePlan(db, { startDate: newStart }))}>
                Skip the questions · plan my usual week
              </Button>
            </div>
          </EmptyState>
        )}
        {error && <div className="mt-3"><Banner tone="orange" title="The plan couldn’t be made">{error}</Banner></div>}
      </>
    );
  }

  const planId = current.plan.id;
  return (
    <>
      <ScreenHeader eyebrow={`${fmtDate(current.plan.startDate)} – ${fmtDate(planLastDay(current.plan))}`} title="Week plan"
        action={busy ? undefined : <NewPlanLink />} />
      <PlanEditor r={current} recipes={recipes} settings={settings} today={today} busy={busy} run={run} />
      {error && <div className="mt-3"><Banner tone="orange" title="That didn’t work">{error}</Banner></div>}

      <StickyBar status={busy}>
        <div className="flex gap-2.5">
          <ShuffleButton disabled={!!busy} onClick={() => void run('Shuffling', () => shuffleRest(db, planId, today))} />
          {current.plan.status === 'active' ? (
            <LinkButton to="/shop" variant="primary" className="h-12 min-w-0 flex-1 !px-4">
              <span className="truncate">Go to the shopping list</span><ArrowRightIcon />
            </LinkButton>
          ) : (
            <Button variant="primary" className="h-12 min-w-0 flex-1 !px-4" disabled={!!busy}
              onClick={() => void run('Saving', async () => { await acceptPlan(db, planId); nav('/shop'); })}>
              <span className="truncate">Looks good · make my list</span>
            </Button>
          )}
        </div>
      </StickyBar>
    </>
  );
}

/** Always on the Plan screen: the walkthrough, for a new plan or a redo of one there is. */
function NewPlanLink() {
  return <LinkButton to="/plan/new" variant="quiet" className="!px-3">+ New plan</LinkButton>;
}

export function ShuffleButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <Button aria-label="Shuffle the rest" className="h-12 shrink-0 !px-4" disabled={disabled} onClick={onClick}>
      <ShuffleIcon />Shuffle
    </Button>
  );
}

/**
 * A week's plan with everything that changes it in place: open a meal (Swap · Keep this · Recipe), tight week and a
 * day's lunches. Used by the Plan screen and the "Plan a week" walkthrough; the caller owns the action bar.
 */
export function PlanEditor({ r, recipes, settings, today, busy, run, layout = 'days' }: {
  r: PlanRecords; recipes: Map<string, Recipe>; settings: Settings; today: ISODate; busy: string | null;
  run: (what: string, f: () => Promise<unknown>) => Promise<void>;
  /** 'days': a card per day (Plan screen). 'list': the week's meals by kind, in no order of days (walkthrough). */
  layout?: 'days' | 'list';
}) {
  const [openMeal, setOpenMeal] = useState<string | null>(null);   // meal id
  const [swapFor, setSwapFor] = useState<string | null>(null);     // meal id
  const [sideFor, setSideFor] = useState<string | null>(null);     // meal id: change its vegetable or fruit
  const planId = r.plan.id;
  const meal = openMeal ? r.meals.find((m) => m.id === openMeal) : undefined;
  const swapping = swapFor ? r.meals.find((m) => m.id === swapFor) : undefined;
  const siding = sideFor ? r.meals.find((m) => m.id === sideFor) : undefined;
  return (
    <>
      <PlanView
        r={r} recipes={recipes} settings={settings} today={today} busy={!!busy} layout={layout}
        onOpen={setOpenMeal}
        onTight={(v) => void run('Re-planning for a tight week', () => setTightWeek(db, planId, v, today))}
        onLunches={(date, l) => void run('Re-planning that day’s lunches', () => changeLunches(db, planId, date, l, today))}
      />
      <MealSheet
        meal={meal} recipe={meal?.recipeId ? recipes.get(meal.recipeId) : undefined} names={personNames(settings, r.plan.week)}
        source={meal?.leftoverOfMealId ? r.meals.find((m) => m.id === meal.leftoverOfMealId) : undefined}
        onClose={() => setOpenMeal(null)}
        onSwap={() => { setSwapFor(openMeal); setOpenMeal(null); }}
        onKeep={(v) => meal && void setKept(db, meal.id, v)}
        onChangeSide={() => { setSideFor(openMeal); setOpenMeal(null); }}
      />
      <SideSheet
        planId={planId} meal={siding} today={today}
        onClose={() => setSideFor(null)}
        onPick={(lineId, ingredientId) => {
          const id = siding!.id;
          setSideFor(null);
          void run(ingredientId ? 'Changing it' : 'Letting the planner pick', () => chooseLineSwap(db, planId, id, lineId, ingredientId, today));
        }}
      />
      <SwapSheet
        planId={planId} meal={swapping} recipes={recipes} today={today}
        onClose={() => setSwapFor(null)}
        onPick={(o) => {
          const slotKey = swapping!.slotKey;
          setSwapFor(null);
          void run('Swapping', () => swapMeal(db, planId, slotKey, o.option, today));
        }}
      />
    </>
  );
}

export function Making() {
  return (
    <Card className="p-5">
      <p role="status" className="m-0 font-display text-lg font-semibold">Making your plan…</p>
      <p className="m-0 mt-1 text-sm text-muted">This takes a few seconds. It’s trying thousands of weeks to find the cheapest one that feeds everyone well.</p>
    </Card>
  );
}

function PlanView({ r, recipes, settings, today, busy, layout, onOpen, onTight, onLunches }: {
  r: PlanRecords; recipes: Map<string, Recipe>; settings: Settings; today: ISODate; busy: boolean; layout: 'days' | 'list';
  onOpen: (mealId: string) => void; onTight: (v: boolean) => void; onLunches: (date: ISODate, l: LunchOverride | null) => void;
}) {
  const days = useMemo(() => {
    const by = new Map<ISODate, PlannedMeal[]>();
    for (const m of [...r.meals].sort((a, b) => a.date.localeCompare(b.date) || mealOrder(a) - mealOrder(b))) by.set(m.date, [...(by.get(m.date) ?? []), m]);
    return [...by.entries()];
  }, [r.meals]);
  const blocking = r.plan.blockingRules ?? [];
  const title = (m: PlannedMeal) => (m.recipeId ? recipes.get(m.recipeId)?.title : undefined) ?? 'A meal';
  const openDay = today > r.plan.startDate ? today : r.plan.startDate;

  return (
    <div className="flex flex-col gap-3">
      {blocking.length > 0 && (
        <Banner tone="orange" title="This plan breaks a rule">
          <span className="flex flex-col gap-1" data-testid="blocking-rules">
            {blocking.slice(0, 3).map((b) => <span key={b}>{b}</span>)}
            {blocking.length > 3 && <span>…and {blocking.length - 3} more.</span>}
          </span>
        </Banner>
      )}
      {r.plan.totals && <WeekCost totals={r.plan.totals} healthWeightCentsPerDay={settings.healthWeightCentsPerDay} />}
      {(r.plan.warnings ?? []).map((w) => <Banner key={w} tone="info" title={w.startsWith('Top up') ? 'Partway through' : 'Before you shop'}>{w}.</Banner>)}
      <Card className="px-4 py-1.5">
        <Switch label="Tight week" hint="Spend the least at the till, even if bigger packs would save later"
          checked={!!r.plan.tightWeek} onChange={(v) => !busy && onTight(v)} />
      </Card>

      {layout === 'list' ? <MealList meals={r.meals} recipes={recipes} onOpen={onOpen} /> : (<>
      <SectionTitle>The week</SectionTitle>
      <div className="flex flex-col gap-2.5">
        {days.map(([date, meals]) => (
          <DayCard key={date} date={date} meals={meals} title={title} onOpen={onOpen}
            defaultOpen={date === openDay} past={date < today}
            override={r.plan.overrides[date]} usual={settings.lunchSchedule[weekdayOf(date)]}
            onLunches={date >= today && !busy ? (l) => onLunches(date, l) : undefined} />
        ))}
      </div>

      <SundayPrep meals={r.meals} recipes={recipes} startDate={r.plan.startDate} lastDay={planLastDay(r.plan)} />
      </>)}
    </div>
  );
}

/** The one money number, and how it's worked out. */
function WeekCost({ totals: t, healthWeightCentsPerDay }: { totals: PlanTotals; healthWeightCentsPerDay: number }) {
  const usedPantry = t.pantryUsedCents >= 50;
  return (
    <>
      <section aria-label="This week" className="relative overflow-hidden rounded-hero bg-linear-to-br from-hero-from to-hero-to px-5 py-5 text-on-brand shadow-hero">
        <span aria-hidden className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full bg-white/25" />
        <span aria-hidden className="pointer-events-none absolute -bottom-16 right-12 h-32 w-32 rounded-full bg-white/15" />
        <p className="relative m-0 text-[13px] font-semibold uppercase tracking-[0.06em] text-on-brand-muted">This week</p>
        <p className="relative m-0 mt-1 font-display text-[30px] font-bold leading-tight" data-testid="plan-cash">{formatCents(t.cashCents)} groceries</p>
        <p className="relative m-0 mt-1 text-[15px] text-on-brand-muted">
          {usedPantry ? `Used ${formatCents(t.pantryUsedCents)} of food you had · ` : ''}Health: {healthWord(t.healthAvg)}
        </p>
      </section>
      <details className="rounded-card border border-line bg-surface shadow-card px-4 py-1">
        <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-brand-text">How is this worked out?</summary>
        <div className="flex flex-col gap-2 pb-3 text-sm leading-relaxed text-muted">
          <p className="m-0">{formatCents(t.cashCents)} is what the shopping list should cost at the till, from the prices you’ve entered or our estimates.</p>
          {t.creditCents > 0 && <p className="m-0">Some of it buys bigger packs that will still be good next week, so this week’s food really costs about {formatCents(t.trueCostCents)}.</p>}
          {usedPantry && <p className="m-0">It also uses {formatCents(t.pantryUsedCents)} of food you already had, starting with what goes off soonest.</p>}
          <p className="m-0">The planner looks for the cheapest week that keeps everyone in their calorie range with fruit and vegetables every day, follows your house rules, and isn’t too samey. It will spend up to {formatCents(healthWeightCentsPerDay)} a day more for a healthier week.</p>
        </div>
      </details>
    </>
  );
}

/** What to make ahead on Sunday (smoothie packs, packed lunches, batch dishes). Nothing shows when there's nothing to prep. */
function SundayPrep({ meals, recipes, startDate, lastDay }: { meals: PlannedMeal[]; recipes: Map<string, Recipe>; startDate: ISODate; lastDay: ISODate }) {
  const preps = useMemo(() => sundayPreps(meals, recipes, startDate, lastDay), [meals, recipes, startDate, lastDay]);
  if (!preps.length) return null;
  return (
    <>
      <SectionTitle>Sunday prep</SectionTitle>
      <div className="flex flex-col gap-2.5">
      {preps.map((prep) => (
      <Card key={prep.sunday} className="divide-y divide-line-soft">
        <p className="m-0 px-4 py-3 text-sm text-muted">Make these on {fmtDate(prep.sunday)} so weekday mornings and packed lunches are quick.</p>
        <ul className="m-0 list-none p-0" aria-label={preps.length > 1 ? `Sunday prep, ${fmtDate(prep.sunday)}` : 'Sunday prep'}>
          {prep.items.map((it) => (
            <li key={it.recipeId} className="flex min-h-14 items-center justify-between gap-3 border-t border-line-soft px-4 py-2.5">
              <span className="flex min-w-0 flex-col">
                <Link to={`/recipes/${encodeURIComponent(it.recipeId)}`} state={{ back: '/plan' }} className="text-[15px] font-semibold text-ink no-underline">{it.title}</Link>
                <span className="text-[13px] text-muted">
                  {it.why === 'smoothie packs' ? 'Freezer packs' : it.why === 'packed lunch' ? 'Packed lunch' : 'Make ahead'} for {dayList(it.dates)}
                </span>
              </span>
              <span className="shrink-0 text-[13px] font-semibold tabular-nums">{servingsText(it.servings)}</span>
            </li>
          ))}
        </ul>
      </Card>
      ))}
      </div>
    </>
  );
}
