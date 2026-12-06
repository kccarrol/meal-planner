// "Plan a week" walkthrough (PLAN-25): a few questions about this week, any dishes the household wants, then the plan to
// check and change, then the shopping list. The household's usual week (Settings) is the starting point every time.
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRightIcon } from '../../components/icons';
import { Banner, Button, Card, ChoiceCard, Chip, LinkButton, SectionTitle, SegmentedControl, StickyBar, Switch, Tag, TextField, useBusy } from '../../components/ui';
import { db } from '../../data/db';
import { todayISO, useIngredients, useSettings } from '../../data/hooks';
import type { ISODate, MealType, Recipe, Settings } from '../../data/schema';
import { listText, storeLists } from '../../data/shopping';
import { addDays, daysBetween, weekdayOf } from '../../domain/dates';
import { formatCents } from '../../domain/money';
import { acceptPlan, shuffleRest } from '../../planner/edits';
import type { Pick } from '../../planner/picks';
import { planForWeek, plansAround, type PlanRecords } from '../../planner/plans';
import { answersFromPlan, planFromAnswers, planTargets, tidyWeek, type PlanTarget, type WeekAnswers } from '../../planner/walkthrough';
import { MAX_GUESTS, MAX_PLAN_DAYS, MIN_PLAN_DAYS, nightsOut, planDays, WEEK_DAYS, weekPeople } from '../../planner/weekPrefs';
import { useRecipeCards } from '../recipes/useRecipes';
import { fmtDate } from '../mealText';
import { personNames } from './MealSheets';
import { Making, PlanEditor, ShuffleButton } from './PlanScreen';

const STEPS = ['This week', 'Dishes you want', 'Your plan', 'Shopping list'];
const MEALS: { value: MealType; label: string }[] = [
  { value: 'breakfast', label: 'Breakfast' }, { value: 'lunch', label: 'Lunch' }, { value: 'dinner', label: 'Dinner' }, { value: 'snack', label: 'Snacks' }
];
type PickType = Pick['mealType'];
const PICK_LABEL: Record<PickType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };

const hasDaycare = (s: Settings, d: ISODate) => (s.lunchSchedule[weekdayOf(d)] ?? []).some((g) => g.mode === 'daycare');

export function PlanWizard() {
  const settings = useSettings();
  const today = todayISO();
  // read once: the choices are what there was when the walkthrough opened, not what it makes along the way
  const [around, setAround] = useState<Awaited<ReturnType<typeof plansAround>>>();
  useEffect(() => { void plansAround(db, today).then(setAround); }, [today]);
  if (!settings || !around) return null;
  const targets = planTargets(today, settings.shoppingDay, around);
  const plans = new Map([around.now, around.upcoming].filter((r): r is PlanRecords => !!r).map((r) => [r.plan.id, r]));
  // a draft not yet under way is where the walkthrough picks up; otherwise a new plan after every plan there is
  const draft = targets.findIndex((t) => t.kind === 'redo' && t.status === 'draft' && !t.underWay);
  const first = draft >= 0 ? draft : 0;
  return <Wizard settings={settings} today={today} targets={targets} startAt={first} initial={answersFor(targets[first]!, plans)} plans={plans} />;
}

const blank = (startDate: ISODate): WeekAnswers => ({ startDate, week: {}, picks: [], tightWeek: false });

/** Starting answers for a choice: blank for a new plan; a redo starts from that plan's answers, for the days it still covers. */
function answersFor(t: PlanTarget, plans: Map<string, PlanRecords>): WeekAnswers {
  const r = t.kind === 'redo' ? plans.get(t.planId) : undefined;
  if (t.kind === 'next' || !r) return blank(t.startDate);
  const a = answersFromPlan(r);
  if (!t.underWay) return a;
  const left = daysBetween(t.startDate, t.end) + 1;
  return {
    ...a, startDate: t.startDate, picks: [],
    week: tidyWeek({ ...a.week, days: Math.max(MIN_PLAN_DAYS, left) })
  };
}

function Wizard({ settings, today, targets, startAt, initial, plans }: {
  settings: Settings; today: ISODate; targets: PlanTarget[]; startAt: number; initial: WeekAnswers; plans: Map<string, PlanRecords>;
}) {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [a, setA] = useState<WeekAnswers>(initial);
  const [ti, setTi] = useState(startAt);
  const target = targets[ti]!;
  const choose = (i: number) => { setTi(i); setA(answersFor(targets[i]!, plans)); };
  const endBefore = target.kind === 'redo' && target.underWay ? target.planId : undefined;
  const [notes, setNotes] = useState<string[]>([]);
  const [madeKey, setMadeKey] = useState<string | null>(null);
  const { busy, error, run } = useBusy();
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { top.current?.closest('main')?.scrollTo(0, 0); }, [step]);

  const length = planDays(a.week);
  const days = useMemo(() => Array.from({ length }, (_, i) => addDays(a.startDate, i)), [a.startDate, length]);
  const people = weekPeople(settings, a.week);
  const off = new Set(a.week.mealsOff ?? []);
  const daycareDays = days.filter((d) => hasDaycare(settings, d) && d >= today);
  const kidsHome = weekPeople(settings, { away: a.week.away }).some((p) => p.kind === 'child');
  const showDaycare = daycareDays.length > 0 && kidsHome && !off.has('lunch');
  /** What the planner gets: tidy answers, no more daycare closures than daycare days. */
  const final: WeekAnswers = {
    ...a, week: tidyWeek({ ...a.week, daycareOff: showDaycare ? Math.min(daycareDays.length, a.week.daycareOff ?? 0) : 0 }),
    // a pick for a day the plan no longer covers goes on any day that suits it
    picks: a.picks.filter((p) => !off.has(p.mealType)).map(({ date: _date, ...p }) => p)
  };
  const key = JSON.stringify({ final, endBefore });

  const make = () => run('Making your plan', async () => {
    const r = await planFromAnswers(db, final, endBefore ? { endBefore } : {});
    setNotes(r.notes);
    setMadeKey(key);
  });
  // the plan is (re)made on arriving at step 3 with new answers; coming back unchanged keeps any swaps
  useEffect(() => { if (step === 2 && madeKey !== key && !busy) void make(); }, [step]);

  const blockNext = step === 0 && (!people.length ? 'Someone has to be eating this week.' : off.size === MEALS.length ? 'Pick at least one meal to plan.' : null);

  return (
    <div ref={top} className="flex min-h-full flex-col">
      <header className="mb-4 flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-medium text-muted">Plan a week · step {step + 1} of {STEPS.length}</span>
          {step < 3 && <LinkButton to="/plan" variant="quiet" className="!min-h-9 !px-2 text-sm">Cancel</LinkButton>}
        </div>
        <h1 className="m-0 font-display text-[28px] font-bold leading-tight">{STEPS[step]}</h1>
        <span className="text-[13px] text-muted">{fmtDate(a.startDate)} – {fmtDate(days[days.length - 1]!)}{length !== WEEK_DAYS ? ` · ${length} days` : ''}</span>
        <div className="mt-2 grid grid-cols-4 gap-1.5" aria-hidden>
          {STEPS.map((s, i) => <span key={s} className={`h-1.5 rounded-full ${i <= step ? 'bg-brand' : 'bg-line'}`} />)}
        </div>
      </header>

      <div className="flex-1">
        {step === 0 && (
          <>
            {targets.length > 1 && <WhichPlan targets={targets} chosen={ti} onChoose={choose} />}
            <WeekStep a={a} setA={setA} settings={settings} days={days} daycareDays={showDaycare ? daycareDays : []} />
          </>
        )}
        {step === 1 && <PicksStep a={a} setA={setA} />}
        {step === 2 && <ReviewStep settings={settings} today={today} start={a.startDate} notes={notes} busy={busy} run={run} made={madeKey === key} />}
        {step === 3 && <ListStep start={a.startDate} end={days[days.length - 1]!} />}
      </div>

      {error && <div className="mt-4"><Banner tone="orange" title={step === 2 ? 'The plan couldn’t be made' : 'That didn’t work'}>{error}</Banner></div>}

      {step < 2 && (
        <StickyBar>
          {blockNext && <p role="status" className="m-0 text-center text-[13px] font-medium text-orange-ink">{blockNext}</p>}
          <div className="flex gap-2.5">
            {step > 0 && <Button className="h-12 shrink-0 !px-5" onClick={() => setStep(step - 1)}>Back</Button>}
            <Button variant="primary" className="h-12 min-w-0 flex-1 !px-4" disabled={!!blockNext} onClick={() => setStep(step + 1)}>
              {step === 1 ? (a.picks.length ? 'Make my plan' : 'Skip · make my plan') : 'Next'}
            </Button>
          </div>
        </StickyBar>
      )}
      {step === 2 && (
        <ReviewBar start={a.startDate} today={today} busy={busy} made={madeKey === key}
          onBack={() => setStep(1)} run={run} onDone={() => setStep(3)} />
      )}
      {step === 3 && (
        <StickyBar>
          <div className="flex gap-2.5">
            <LinkButton to="/plan" className="h-12 shrink-0 !px-4">Week plan</LinkButton>
            <Button variant="primary" className="h-12 min-w-0 flex-1 !px-4" onClick={() => nav('/shop')}>
              <span className="truncate">Start shopping</span><ArrowRightIcon />
            </Button>
          </div>
        </StickyBar>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- step 1: this week

/** A new plan after every plan there is, or a redo of one: shown only when there's already a plan. */
function WhichPlan({ targets, chosen, onChoose }: { targets: PlanTarget[]; chosen: number; onChoose: (i: number) => void }) {
  return (
    <>
      <SectionTitle className="mb-2 mt-0">Which plan</SectionTitle>
      <div role="radiogroup" aria-label="Which plan" className="mb-4 flex flex-col gap-2">
        {targets.map((t, i) => (
          <ChoiceCard key={t.kind === 'next' ? 'next' : t.planId} checked={i === chosen} onClick={() => onChoose(i)}
            label={t.kind === 'next' ? 'A new plan' : `Redo ${fmtDate(t.oldStart)} – ${fmtDate(t.end)}`}>
            <span className="text-[13px] text-muted">
              {t.kind === 'next' ? `Starts ${fmtDate(t.startDate)}, after the plans you have`
                : t.underWay ? `Keeps what’s been made and bought; plans again from ${fmtDate(t.startDate)}`
                : t.status === 'draft' ? 'Replaces this draft'
                : 'Replaces it and its shopping list'}
            </span>
          </ChoiceCard>
        ))}
      </div>
    </>
  );
}

function WeekStep({ a, setA, settings, days, daycareDays }: {
  a: WeekAnswers; setA: (f: (x: WeekAnswers) => WeekAnswers) => void; settings: Settings; days: ISODate[]; daycareDays: ISODate[];
}) {
  const names = personNames(settings);
  const household = weekPeople(settings);
  const away = new Set(a.week.away ?? []);
  const off = new Set(a.week.mealsOff ?? []);
  const out = nightsOut(a.week);
  const closed = Math.min(daycareDays.length, a.week.daycareOff ?? 0);
  const guests = a.week.guests ?? 0;
  const setWeek = (p: Partial<WeekAnswers['week']>) => setA((x) => ({ ...x, week: { ...x.week, ...p } }));
  const toggle = <T,>(arr: T[] | undefined, v: T) => (arr ?? []).includes(v) ? (arr ?? []).filter((y) => y !== v) : [...(arr ?? []), v];
  const eating = household.filter((p) => !away.has(p.id)).length + guests;
  const dinners = off.has('dinner') ? 0 : days.length - out;
  const planned = MEALS.filter((m) => !off.has(m.value)).map((m) => m.label.toLowerCase());

  return (
    <>
      <p className="mt-0 text-[15px] text-muted">Just for this week. Your usual week stays as it is in Settings.</p>

      <SectionTitle>How long</SectionTitle>
      <label className="flex min-h-14 items-center justify-between gap-3 rounded-card border border-line bg-surface px-3.5 py-2 shadow-card">
        <span className="flex flex-col">
          <span className="text-[15px]">Plan through</span>
          <span className="text-[13px] text-muted">Fewer days if you’re away; up to two weeks if you shop less often.</span>
        </span>
        <select value={days.length} aria-label="Plan through"
          onChange={(e) => setWeek({ days: Number(e.target.value) })}
          className="min-h-11 rounded-2xl border border-control bg-surface px-3 text-[16px] text-ink">
          {Array.from({ length: MAX_PLAN_DAYS - MIN_PLAN_DAYS + 1 }, (_, i) => MIN_PLAN_DAYS + i).map((n) => (
            <option key={n} value={n}>{fmtDate(addDays(a.startDate, n - 1))} · {n === WEEK_DAYS ? 'a week' : n === MAX_PLAN_DAYS ? 'two weeks' : `${n} days`}</option>
          ))}
        </select>
      </label>

      <SectionTitle>Who’s eating</SectionTitle>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Who’s eating">
        {household.map((p) => (
          <Chip key={p.id} selected={!away.has(p.id)} onToggle={() => setWeek({ away: toggle(a.week.away, p.id) })}>{names.get(p.id) ?? p.id}</Chip>
        ))}
      </div>
      <Card className="mt-3 flex min-h-14 items-center justify-between gap-3 px-3.5 py-2">
        <span className="flex flex-col">
          <span className="text-[15px]">Guests</span>
          <span className="text-[13px] text-muted">Planned as adults, at every meal</span>
        </span>
        <span className="flex items-center gap-2">
          <Button aria-label="Fewer guests" className="!h-11 !w-11 !px-0" disabled={!guests} onClick={() => setWeek({ guests: guests - 1 })}>−</Button>
          <span className="w-6 text-center font-display text-lg font-semibold tabular-nums" data-testid="guests">{guests}</span>
          <Button aria-label="More guests" className="!h-11 !w-11 !px-0" disabled={guests >= MAX_GUESTS} onClick={() => setWeek({ guests: guests + 1 })}>+</Button>
        </span>
      </Card>

      <SectionTitle>Meals to plan</SectionTitle>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Meals to plan">
        {MEALS.map((m) => (
          <Chip key={m.value} selected={!off.has(m.value)} onToggle={() => setWeek({ mealsOff: toggle(a.week.mealsOff, m.value) })}>{m.label}</Chip>
        ))}
      </div>
      {off.size > 0 && off.size < MEALS.length && (
        <p className="mb-0 mt-2 text-[13px] text-muted">Meals you turn off aren’t planned or shopped for.</p>
      )}

      {!off.has('dinner') && (
        <>
          <SectionTitle>Nights off from cooking</SectionTitle>
          <CountRow label="Nights out" hint="Eating out, takeout or at friends’: that many fewer dinners" value={out} max={days.length}
            testId="nights-out" onChange={(n) => setWeek({ nightsOut: n, noDinner: undefined })} />
        </>
      )}

      {daycareDays.length > 0 && (
        <>
          <SectionTitle>Daycare closed</SectionTitle>
          <CountRow label="Days daycare is closed" hint={`The kids eat lunch at home with everyone instead. ${daycareDays.length} daycare ${daycareDays.length === 1 ? 'lunch' : 'lunches'} usually.`}
            value={closed} max={daycareDays.length} testId="daycare-off" onChange={(n) => setWeek({ daycareOff: n })} />
        </>
      )}

      <SectionTitle>Budget</SectionTitle>
      <Card className="px-4 py-1.5">
        <Switch label="Tight week" hint="Spend the least at the till, even if bigger packs would save later"
          checked={a.tightWeek} onChange={(v) => setA((x) => ({ ...x, tightWeek: v }))} />
      </Card>

      <p className="mb-0 mt-4 text-[13px] text-muted" data-testid="week-summary">
        {eating === 0 ? 'Nobody is eating yet.'
          : `${days.length} days · ${eating} ${eating === 1 ? 'person' : 'people'} · ${planned.length ? planned.join(', ') : 'no meals'}${planned.includes('dinner') ? ` · ${dinners} ${dinners === 1 ? 'dinner' : 'dinners'} to cook` : ''}`}
      </p>
    </>
  );
}

/** A number with − and + (nights out, days daycare is closed). */
function CountRow({ label, hint, value, max, testId, onChange }: {
  label: string; hint: string; value: number; max: number; testId: string; onChange: (n: number) => void;
}) {
  return (
    <Card className="flex min-h-14 items-center justify-between gap-3 px-3.5 py-2">
      <span className="flex flex-col">
        <span className="text-[15px]">{label}</span>
        <span className="text-[13px] text-muted">{hint}</span>
      </span>
      <span className="flex items-center gap-2">
        <Button aria-label={`Fewer: ${label}`} className="!h-11 !w-11 !px-0" disabled={value <= 0} onClick={() => onChange(value - 1)}>−</Button>
        <span className="w-6 text-center font-display text-lg font-semibold tabular-nums" data-testid={testId}>{value}</span>
        <Button aria-label={`More: ${label}`} className="!h-11 !w-11 !px-0" disabled={value >= max} onClick={() => onChange(value + 1)}>+</Button>
      </span>
    </Card>
  );
}

// ---------------------------------------------------------------- step 2: dishes you want

function PicksStep({ a, setA }: { a: WeekAnswers; setA: (f: (x: WeekAnswers) => WeekAnswers) => void }) {
  const cards = useRecipeCards();
  const off = new Set(a.week.mealsOff ?? []);
  const types = (['dinner', 'lunch', 'breakfast'] as const).filter((t) => !off.has(t));
  const [type, setType] = useState<PickType>(types[0] ?? 'dinner');
  const [q, setQ] = useState('');
  const byId = useMemo(() => new Map((cards ?? []).map((c) => [c.recipe.id, c])), [cards]);
  const picked = new Set(a.picks.filter((p) => p.mealType === type).map((p) => p.recipeId));
  const hits = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (cards ?? [])
      .filter((c) => c.recipe.mealTypes.includes(type) && c.rating !== 'dislike' && !picked.has(c.recipe.id))
      .filter((c) => words.every((w) => `${c.recipe.title} ${c.recipe.tags.join(' ')}`.toLowerCase().includes(w)))
      .sort((x, y) => Number(y.rating === 'fav') - Number(x.rating === 'fav') || y.cookedCount - x.cookedCount || x.recipe.title.localeCompare(y.recipe.title))
      .slice(0, q ? 8 : 6);
  }, [cards, q, type, a.picks]);

  if (!types.length) {
    return <p className="mt-0 text-[15px] text-muted">There’s nothing to pick: only snacks are planned this week. Tap “Make my plan”.</p>;
  }
  const add = (r: Recipe) => setA((x) => ({ ...x, picks: [...x.picks, { recipeId: r.id, mealType: type }] }));
  const remove = (i: number) => setA((x) => ({ ...x, picks: x.picks.filter((_, j) => j !== i) }));
  const shown = a.picks.map((p, i) => ({ p, i })).filter(({ p }) => !off.has(p.mealType));

  return (
    <>
      <p className="mt-0 text-[15px] text-muted">Craving something, or need to use something up? Add it to the week and the planner fills in the rest around it. Or skip this and let it choose everything.</p>

      {shown.length > 0 && (
        <>
          <SectionTitle>Your picks ({shown.length})</SectionTitle>
          <Card className="divide-y divide-line-soft">
            <ul className="m-0 list-none p-0" aria-label="Your picks">
              {shown.map(({ p, i }) => {
                const r = byId.get(p.recipeId)?.recipe;
                return (
                  <li key={`${p.recipeId}-${i}`} className="border-t border-line-soft px-4 py-3 first:border-t-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[15px] font-semibold">{r?.title ?? 'A recipe'}</span>
                        <span className="text-[13px] text-muted">{PICK_LABEL[p.mealType]}{r ? ` · ${r.activeMin} min hands-on` : ''}</span>
                      </span>
                      <Button variant="quiet" className="!px-2" aria-label={`Remove ${r?.title ?? 'pick'}`} onClick={() => remove(i)}>Remove</Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        </>
      )}

      <SectionTitle>Add a dish</SectionTitle>
      {types.length > 1 && (
        <div className="mb-3"><SegmentedControl label="Meal" value={type} options={types.map((t) => ({ value: t, label: PICK_LABEL[t] }))} onChange={setType} /></div>
      )}
      <TextField label="Search recipes" placeholder={type === 'dinner' ? 'e.g. chili, chicken, pasta' : 'Search by name'} value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="mb-2 mt-3 text-[13px] text-muted">{q ? `${hits.length ? 'Matches' : 'No matches'}` : 'Favorites and most made'}</p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Recipes to add">
        {hits.map((c) => (
          <li key={c.recipe.id}>
            <button type="button" onClick={() => add(c.recipe)} aria-label={`Add ${c.recipe.title}`}
              className="flex min-h-14 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-2.5 text-left text-ink shadow-card">
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[15px] font-semibold">{c.recipe.title}</span>
                <span className="text-[13px] text-muted">{c.recipe.activeMin} min · {formatCents(c.costCents)} a serving</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {c.rating === 'fav' && <Tag tone="brand">Favorite</Tag>}
                <span aria-hidden className="text-xl font-semibold text-brand-text">+</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------- step 3: your plan

function ReviewStep({ settings, today, start, notes, busy, run, made }: {
  settings: Settings; today: ISODate; start: ISODate; notes: string[]; busy: string | null; made: boolean;
  run: (what: string, f: () => Promise<unknown>) => Promise<void>;
}) {
  const r = useLiveQuery(() => planForWeek(db, start), [start]);
  const recipes = useLiveQuery(async () => new Map((await db.recipes.toArray()).map((x) => [x.id, x])));
  if (busy === 'Making your plan') return <Making />;
  if (!made || !r || !recipes) return null;
  return (
    <>
      <p className="mt-0 text-[15px] text-muted">The week’s meals, to make in any order. Tap one to swap it, keep it or see the recipe; Shuffle changes the rest.</p>
      {notes.length > 0 && (
        <div className="mb-3">
          <Banner tone="info" title="About the dishes you picked">
            <span className="flex flex-col gap-1" data-testid="pick-notes">{notes.map((n) => <span key={n}>{n}</span>)}</span>
          </Banner>
        </div>
      )}
      <PlanEditor r={r} recipes={recipes} settings={settings} today={today} busy={busy} run={run} prep={false} />
    </>
  );
}

function ReviewBar({ start, today, busy, made, onBack, run, onDone }: {
  start: ISODate; today: ISODate; busy: string | null; made: boolean; onBack: () => void;
  run: (what: string, f: () => Promise<unknown>) => Promise<void>; onDone: () => void;
}) {
  const r = useLiveQuery(() => planForWeek(db, start), [start]);
  const ready = made && !!r && !busy;
  return (
    <StickyBar status={busy === 'Making your plan' ? null : busy}>
      <div className="flex gap-2.5">
        <Button className="h-12 shrink-0 !px-4" disabled={!!busy} onClick={onBack}>Back</Button>
        <ShuffleButton disabled={!ready} onClick={() => r && void run('Shuffling', () => shuffleRest(db, r.plan.id, today))} />
        <Button variant="primary" className="h-12 min-w-0 flex-1 !px-4" disabled={!ready}
          onClick={() => r && void run('Saving', async () => { await acceptPlan(db, r.plan.id); onDone(); })}>
          <span className="truncate">Looks good</span>
        </Button>
      </div>
    </StickyBar>
  );
}

// ---------------------------------------------------------------- step 4: the shopping list

function ListStep({ start, end }: { start: ISODate; end: ISODate }) {
  const ings = useIngredients();
  const data = useLiveQuery(async () => ({ r: await planForWeek(db, start), stores: await db.stores.orderBy('sortOrder').toArray() }), [start]);
  const [copied, setCopied] = useState<string | null>(null);
  const lists = useMemo(() => {
    if (!data?.r || !ings) return [];
    return storeLists(data.r.shopping, ings.byId, data.stores.length ? data.stores : [{ id: 'store', name: 'Store', sortOrder: 0 }]);
  }, [data, ings]);
  if (!data || !ings) return null;
  if (!data.r) return <Banner tone="orange" title="The plan is gone">Go back to the week plan and make a new one.</Banner>;
  const total = lists.reduce((t, l) => t + l.totalCents, 0);
  const count = lists.reduce((t, l) => t + l.aisles.reduce((n, x) => n + x.rows.length, 0), 0);
  const text = listText(lists, `Groceries for ${fmtDate(start)} – ${fmtDate(end)}`);
  const share = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: 'Shopping list', text }); setCopied('Shared'); return; }
      await navigator.clipboard.writeText(text);
      setCopied('Copied to the clipboard');
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setCopied('Couldn’t copy it. Open the list instead.');
    }
  };

  return (
    <>
      <section aria-label="Shopping total" className="relative overflow-hidden rounded-hero bg-linear-to-br from-hero-from to-hero-to px-5 py-5 text-on-brand shadow-hero">
        <span aria-hidden className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full bg-white/25" />
        <p className="relative m-0 text-[13px] font-semibold uppercase tracking-[0.06em] text-on-brand-muted">Your plan is set</p>
        <p className="relative m-0 mt-1 font-display text-[30px] font-bold leading-tight" data-testid="list-total">{formatCents(total)} groceries</p>
        <p className="relative m-0 mt-1 text-[15px] text-on-brand-muted">
          {count ? `${count} ${count === 1 ? 'thing' : 'things'} to buy${lists.length > 1 ? ` at ${lists.length} stores` : lists[0] ? ` at ${lists[0].store.name}` : ''}` : 'You have everything already'}
        </p>
      </section>
      {count > 0 && (
        <>
          <div className="mt-3 flex items-center gap-3">
            <Button onClick={() => void share()}>Share or copy the list</Button>
            {copied && <span role="status" className="text-[13px] text-muted">{copied}</span>}
          </div>
          {lists.map((l) => (
            <section key={l.store.id} aria-label={l.store.name}>
              {lists.length > 1 && <h2 className="mb-0 mt-5 font-display text-lg font-semibold">{l.store.name} · {formatCents(l.totalCents)}</h2>}
              {l.aisles.map((x) => (
                <div key={x.aisle}>
                  <SectionTitle>{x.label}</SectionTitle>
                  <Card className="divide-y divide-line-soft">
                    {x.rows.map((row) => (
                      <div key={row.item.id} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
                        <span className="flex min-w-0 flex-col">
                          <span className="text-[15px] font-semibold">{row.name}</span>
                          {row.amount && <span className="text-[13px] text-muted">{row.amount}</span>}
                        </span>
                        <span className="shrink-0 text-[13px] font-semibold tabular-nums">{formatCents(row.cents)}</span>
                      </div>
                    ))}
                  </Card>
                </div>
              ))}
            </section>
          ))}
          <p className="mb-0 mt-4 text-[13px] text-muted">Tick things off on the Shop tab as you go: they go straight into your pantry.</p>
        </>
      )}
    </>
  );
}
