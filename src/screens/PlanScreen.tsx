// Week plan (DESIGN §4, M5b): one money number, a day card per day, and each meal's Swap · Keep this · Recipe.
// "Shuffle the rest" re-plans around kept meals; "Looks good" makes it the week's plan. Sunday prep is a view of it.
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { EmptyState } from '../components/EmptyState';
import { ScreenHeader } from '../components/ScreenHeader';
import { Banner, BottomSheet, Button, Card, SectionTitle, Switch, Tag } from '../components/ui';
import { db } from '../data/db';
import { todayISO, useSettings } from '../data/hooks';
import type { ISODate, PlannedMeal, Recipe, Settings } from '../data/schema';
import { addDays, weekStart, weekdayOf } from '../domain/dates';
import { healthWord } from '../domain/health';
import { formatCents } from '../domain/money';
import type { SwapOption } from '../planner/engine';
import {
  acceptPlan, generatePlan, planForWeek, setKept, setTightWeek, shuffleRest, swapChoices, swapMeal, type PlanRecords
} from '../planner/plans';
import { changeLunches, isSettled, replanFromToday, setTightWeekFrom, swapChoicesFrom, swapMealFrom, underWay } from '../planner/week';
import type { LunchOverride } from '../planner/engine';
import { fmtDate, mealOrder as order, OutcomeTag, sentence, slotLabel } from './mealText';
import { dayList, sundayPrep } from '../planner/prep';

const DAY_NAME = { sat: 'Saturday', sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' } as const;

function personNames(s: Settings | null | undefined): Map<string, string> {
  return new Map([
    ...(s?.adults ?? []).map((a, i): [string, string] => [a.id, a.name || `Adult ${i + 1}`]),
    ...(s?.kids ?? []).map((k): [string, string] => [k.id, k.name || `the ${k.ageYears}-year-old`])
  ]);
}

const servingsText = (n: number) => `${Math.round(n * 10) / 10} ${Math.abs(n - 1) < 0.05 ? 'serving' : 'servings'}`;

export function PlanScreen() {
  const settings = useSettings();
  const nav = useNavigate();
  const today = todayISO();
  const thisWeek = weekStart(today, settings?.shoppingDay ?? 'sat');
  const nextWeek = addDays(thisWeek, 7);
  const newStart = today === thisWeek ? today : nextWeek;
  const current = useLiveQuery(async () => (await planForWeek(db, thisWeek)) ?? (await planForWeek(db, nextWeek)) ?? null, [thisWeek, nextWeek]);
  const recipes = useLiveQuery(async () => new Map((await db.recipes.toArray()).map((r) => [r.id, r])));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openMeal, setOpenMeal] = useState<string | null>(null);   // meal id
  const [swapFor, setSwapFor] = useState<string | null>(null);     // meal id

  const run = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try { await f(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  };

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
        <ScreenHeader eyebrow={`From ${fmtDate(newStart)}`} title="Week plan" />
        {busy ? <Making /> : (
          <EmptyState title="No plan yet">
            <p className="m-0 mb-3">The planner picks a week of meals from your recipes, using what you have first and spending as little as it can.</p>
            <Button variant="primary" block onClick={() => void run('Making your plan', () => generatePlan(db, { startDate: newStart }))}>
              Plan the week from {fmtDate(newStart)}
            </Button>
          </EmptyState>
        )}
        {error && <div className="mt-3"><Banner tone="orange" title="The plan couldn’t be made">{error}</Banner></div>}
      </>
    );
  }

  const meal = openMeal ? current.meals.find((m) => m.id === openMeal) : undefined;
  const swapMealRow = swapFor ? current.meals.find((m) => m.id === swapFor) : undefined;
  const going = underWay(current, today);   // the week has started: changes keep what's been made
  return (
    <>
      <ScreenHeader eyebrow={`${fmtDate(current.plan.startDate)} – ${fmtDate(addDays(current.plan.startDate, 6))}`} title="Week plan" />
      <PlanView
        r={current} recipes={recipes} settings={settings} busy={busy}
        onOpen={setOpenMeal}
        onTight={(v) => void run('Re-planning for a tight week', () => going ? setTightWeekFrom(db, current.plan.id, v, today) : setTightWeek(db, current.plan.id, v))}
        today={today}
        onLunches={(date, l) => void run('Re-planning that day’s lunches', () => changeLunches(db, current.plan.id, date, l, today))}
      />
      {error && <div className="mt-3"><Banner tone="orange" title="That didn’t work">{error}</Banner></div>}

      <div className="sticky bottom-0 -mx-5 mt-5 flex flex-col gap-1.5 border-t border-line-soft bg-bg/95 px-5 pb-2 pt-2.5 backdrop-blur">
        {busy && <p role="status" className="m-0 text-center text-[13px] text-muted">{busy}…</p>}
        <div className="grid grid-cols-[auto_1fr] gap-2">
        <Button className="whitespace-nowrap !px-3" disabled={!!busy} onClick={() => void run('Shuffling', () => going ? replanFromToday(db, current.plan.id, today, undefined, Math.floor(Math.random() * 2 ** 31)) : shuffleRest(db, current.plan.id))}>
          Shuffle the rest
        </Button>
        {current.plan.status === 'active' ? (
          <Link to="/shop" className="flex min-h-11 whitespace-nowrap items-center justify-center rounded-xl border border-green bg-green text-[15px] font-semibold text-white no-underline">
            Go to the shopping list
          </Link>
        ) : (
          <Button variant="primary" className="whitespace-nowrap !px-3" disabled={!!busy}
            onClick={() => void run('Saving', async () => { await acceptPlan(db, current.plan.id); nav('/shop'); })}>
            Looks good · make my list
          </Button>
        )}
        </div>
      </div>

      <MealSheet
        meal={meal} recipe={meal?.recipeId ? recipes.get(meal.recipeId) : undefined} names={personNames(settings)}
        source={meal?.leftoverOfMealId ? current.meals.find((m) => m.id === meal.leftoverOfMealId) : undefined}
        onClose={() => setOpenMeal(null)}
        onSwap={() => { setSwapFor(openMeal); setOpenMeal(null); }}
        onKeep={(v) => meal && void setKept(db, meal.id, v)}
      />
      <SwapSheet
        planId={current.plan.id} meal={swapMealRow} recipes={recipes} going={going} today={today}
        onClose={() => setSwapFor(null)}
        onPick={(o) => {
          const m = swapMealRow!;
          setSwapFor(null);
          void run('Swapping', () => going ? swapMealFrom(db, current.plan.id, m.slotKey, o.option, today) : swapMeal(db, current.plan.id, m.slotKey, o.option));
        }}
      />
    </>
  );
}

function Making() {
  return (
    <Card className="p-5">
      <p role="status" className="m-0 font-display text-lg font-semibold">Making your plan…</p>
      <p className="m-0 mt-1 text-sm text-muted">This takes a few seconds. It’s trying thousands of weeks to find the cheapest one that feeds everyone well.</p>
    </Card>
  );
}

function PlanView({ r, recipes, settings, busy, onOpen, onTight, today, onLunches }: {
  r: PlanRecords; recipes: Map<string, Recipe>; settings: Settings; busy: string | null;
  onOpen: (mealId: string) => void; onTight: (v: boolean) => void;
  today: ISODate; onLunches: (date: ISODate, l: LunchOverride | null) => void;
}) {
  const t = r.plan.totals;
  const days = useMemo(() => {
    const by = new Map<ISODate, PlannedMeal[]>();
    for (const m of [...r.meals].sort((a, b) => a.date.localeCompare(b.date) || order(a) - order(b))) by.set(m.date, [...(by.get(m.date) ?? []), m]);
    return [...by.entries()];
  }, [r.meals]);
  const prep = useMemo(() => sundayPrep(r.meals, recipes, r.plan.startDate), [r.meals, recipes, r.plan.startDate]);
  const blocking = r.plan.blockingRules ?? [];
  const title = (m: PlannedMeal) => (m.recipeId ? recipes.get(m.recipeId)?.title : undefined) ?? 'A meal';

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
      {t && (
        <section aria-label="This week" className="rounded-[18px] bg-green px-5 py-4 text-white">
          <p className="m-0 font-display text-[30px] font-bold leading-tight" data-testid="plan-cash">{formatCents(t.cashCents)} groceries</p>
          <p className="m-0 mt-1 text-[15px] text-on-green-muted">
            {t.pantryUsedCents >= 50 ? `Used ${formatCents(t.pantryUsedCents)} of food you had · ` : ''}Health: {healthWord(t.healthAvg)}
          </p>
        </section>
      )}
      {(r.plan.warnings ?? []).map((w) => <Banner key={w} tone="blue" title="Before you shop">{w}.</Banner>)}
      {t && (
        <details className="rounded-[14px] border border-line bg-surface px-4 py-1">
          <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-green-text">How is this worked out?</summary>
          <div className="flex flex-col gap-2 pb-3 text-sm leading-relaxed text-muted">
            <p className="m-0">{formatCents(t.cashCents)} is what the shopping list should cost at the till, from the prices you’ve entered or our estimates.</p>
            {t.creditCents > 0 && <p className="m-0">Some of it buys bigger packs that will still be good next week, so this week’s food really costs about {formatCents(t.trueCostCents)}.</p>}
            {t.pantryUsedCents >= 50 && <p className="m-0">It also uses {formatCents(t.pantryUsedCents)} of food you already had, starting with what goes off soonest.</p>}
            <p className="m-0">The planner looks for the cheapest week that keeps everyone in their calorie range with fruit and vegetables every day, follows your house rules, and isn’t too samey. It will spend up to {formatCents(settings.healthWeightCentsPerDay)} a day more for a healthier week.</p>
          </div>
        </details>
      )}
      <Card className="px-4 py-1.5">
        <Switch label="Tight week" hint="Spend the least at the till, even if bigger packs would save later"
          checked={!!r.plan.tightWeek} onChange={(v) => !busy && onTight(v)} />
      </Card>

      <SectionTitle>The week</SectionTitle>
      <div className="flex flex-col gap-2.5">
        {days.map(([date, meals]) => (
          <DayCard key={date} date={date} meals={meals} title={title} onOpen={onOpen}
            defaultOpen={date === (today > r.plan.startDate ? today : r.plan.startDate)} past={date < today}
            override={r.plan.overrides[date]} usual={settings.lunchSchedule[weekdayOf(date)]}
            onLunches={date >= today && !busy ? (l) => onLunches(date, l) : undefined} />
        ))}
      </div>

      {prep.items.length > 0 && (
        <>
          <SectionTitle>Sunday prep</SectionTitle>
          <Card className="divide-y divide-line-soft" >
            <p className="m-0 px-4 py-3 text-sm text-muted">Make these on {fmtDate(prep.sunday)} so weekday mornings and packed lunches are quick.</p>
            <ul className="m-0 list-none p-0" aria-label="Sunday prep">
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
        </>
      )}
    </div>
  );
}

function DayCard({ date, meals, title, onOpen, defaultOpen, past, override, usual, onLunches }: {
  date: ISODate; meals: PlannedMeal[]; title: (m: PlannedMeal) => string; onOpen: (id: string) => void; defaultOpen: boolean;
  past: boolean; override?: LunchOverride; usual?: Settings['lunchSchedule'][keyof Settings['lunchSchedule']];
  onLunches?: (l: LunchOverride | null) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [lunchSheet, setLunchSheet] = useState(false);
  const hasDaycare = (usual ?? []).some((g) => g.mode === 'daycare');
  const closed = !!override?.length && override.every((g) => g.group === 'all' && g.mode === 'home');
  const dinner = meals.find((m) => m.slot === 'dinner');
  const others = meals.filter((m) => m !== dinner);
  const id = `day-${date}`;
  return (
    <Card>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="flex min-h-16 w-full items-center justify-between gap-3 rounded-[14px] bg-transparent px-4 py-3 text-left text-ink">
        <span className="flex min-w-0 flex-col">
          <span className="text-[13px] font-semibold text-muted">{DAY_NAME[weekdayOf(date)]} · {fmtDate(date).split(', ')[1]}{past ? ' · done' : ''}{closed ? ' · daycare closed' : ''}</span>
          <span className="text-[16px] font-semibold leading-snug">{dinner ? title(dinner) : 'No dinner planned'}</span>
          {!open && <span className="truncate text-[13px] text-muted">{others.map(title).join(' · ')}</span>}
        </span>
        <span aria-hidden className={`shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
      </button>
      {open && (
        <ul id={id} className="m-0 list-none border-t border-line-soft p-0" aria-label={DAY_NAME[weekdayOf(date)]}>
          {meals.map((m) => (
            <li key={m.id} className="border-t border-line-soft first:border-t-0">
              <button type="button" onClick={() => onOpen(m.id)} data-testid={`meal-${m.slotKey}`}
                className="flex min-h-14 w-full flex-col items-start gap-0.5 bg-transparent px-4 py-2.5 text-left text-ink">
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-[12px] font-bold uppercase tracking-[0.05em] text-muted">{slotLabel(m)}</span>
                  <span className="flex gap-1.5">
                    <OutcomeTag meal={m} />
                    {m.locked && !isSettled(m) && <Tag tone="green">Kept</Tag>}
                    {m.kind === 'leftover' && <Tag tone="blue">Leftovers</Tag>}
                  </span>
                </span>
                <span className="text-[15px] font-semibold leading-snug">{title(m)}</span>
                <span className="text-[13px] text-muted">{sentence(m.explanation)}</span>
              </button>
            </li>
          ))}
          {onLunches && hasDaycare && (
            <li className="border-t border-line-soft px-4 py-2">
              <Button variant="quiet" className="!px-0" onClick={() => setLunchSheet(true)}>Change lunches</Button>
            </li>
          )}
        </ul>
      )}
      <BottomSheet open={lunchSheet} onClose={() => setLunchSheet(false)} title={`${DAY_NAME[weekdayOf(date)]}’s lunches`}>
        <div role="radiogroup" aria-label="Lunches" className="flex flex-col gap-2 pb-2">
          {[
            { label: 'As usual', hint: 'Packed daycare lunch for the kids; the adults eat at home', value: null as LunchOverride | null, on: !closed },
            { label: 'Daycare closed', hint: 'Everyone has lunch at home together', value: [{ group: 'all', mode: 'home' }] as LunchOverride, on: closed }
          ].map((o) => (
            <button key={o.label} type="button" role="radio" aria-checked={o.on}
              onClick={() => { setLunchSheet(false); if (!o.on) onLunches?.(o.value); }}
              className={`flex flex-col items-start gap-0.5 rounded-[14px] border px-4 py-3 text-left text-ink ${o.on ? 'border-2 border-green bg-green-wash' : 'border-line bg-surface'}`}>
              <span className="text-[15px] font-semibold">{o.label}</span>
              <span className="text-[13px] text-muted">{o.hint}</span>
            </button>
          ))}
          <p className="m-0 text-[13px] text-muted">Only this day’s lunches (and leftovers made from them) are planned again.</p>
        </div>
      </BottomSheet>
    </Card>
  );
}

function MealSheet({ meal, recipe, source, names, onClose, onSwap, onKeep }: {
  meal?: PlannedMeal; recipe?: Recipe; source?: PlannedMeal; names: Map<string, string>;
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
          <Link to={`/recipes/${encodeURIComponent(meal.recipeId ?? '')}`} state={{ back: '/plan' }}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold text-ink no-underline">
            Recipe
          </Link>
        </div>
      )}>
      {meal && (
        <div className="flex flex-col gap-3 text-[15px]">
          <p className="m-0 text-muted">{DAY_NAME[weekdayOf(meal.date)]} · {slotLabel(meal)}{source ? ` · leftovers from ${DAY_NAME[weekdayOf(source.date)]}’s ${slotLabel(source).toLowerCase()}` : ''}</p>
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
            <Banner tone="blue" title="For the little one">{meal.prepNotes.join(' ')}</Banner>
          ) : null}
          {meal.locked && <p className="m-0 text-[13px] text-muted">Kept: Shuffle the rest won’t change it.</p>}
        </div>
      )}
    </BottomSheet>
  );
}

function SwapSheet({ planId, meal, recipes, going, today, onClose, onPick }: {
  planId: string; meal?: PlannedMeal; recipes: Map<string, Recipe>; going: boolean; today: ISODate; onClose: () => void; onPick: (o: SwapOption) => void;
}) {
  const [choices, setChoices] = useState<SwapOption[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    setChoices(null);
    setPicked(null);
    if (!meal) return;
    let live = true;
    // let the sheet open before the work starts
    const find = going ? swapChoicesFrom(db, planId, meal.slotKey, today) : swapChoices(db, planId, meal.slotKey);
    const t = setTimeout(() => { void find.then((c) => { if (live) setChoices(c); }); }, 30);
    return () => { live = false; clearTimeout(t); };
  }, [planId, meal?.slotKey, meal, going, today]);
  const choice = picked !== null ? choices?.[picked] : undefined;
  return (
    <BottomSheet open={!!meal} onClose={onClose} title={`Swap ${meal ? slotLabel(meal).toLowerCase() : 'meal'}`}
      footer={<Button variant="primary" block disabled={!choice} onClick={() => choice && onPick(choice)}>Use this meal</Button>}>
      {!choices ? <p role="status" className="m-0 py-4 text-muted">Finding other meals…</p>
        : choices.length === 0 ? <p className="m-0 py-4 text-muted">No other meal fits here without breaking a rule.</p>
        : (
          <div role="radiogroup" aria-label="Other meals" className="flex flex-col gap-2">
            {choices.map((c, i) => {
              const r = recipes.get(c.recipeId);
              const d = Math.round(c.cashDeltaCents);
              return (
                <button key={i} type="button" role="radio" aria-checked={picked === i} onClick={() => setPicked(i)}
                  className={`flex flex-col items-start gap-1 rounded-[14px] border px-4 py-3 text-left text-ink ${picked === i ? 'border-2 border-green bg-green-wash' : 'border-line bg-surface'}`}>
                  <span className="text-[15px] font-semibold">{r?.title ?? c.recipeId}{c.option.type === 'leftover' ? ' (leftovers)' : ''}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {d <= -1 ? <Tag tone="green">Saves {formatCents(-d)}</Tag> : d >= 1 ? <Tag tone="orange">Costs {formatCents(d)} more</Tag> : <Tag>Same price</Tag>}
                    <Tag>{c.health}</Tag>
                  </span>
                  <span className="text-[13px] text-muted">{sentence(c.meal.explanation)}</span>
                </button>
              );
            })}
          </div>
        )}
    </BottomSheet>
  );
}
