// Today (DESIGN §4): the week's meals still to eat (they aren't tied to days), dishes to eat soon first, with one tap
// to mark one made; what to use up soon, the shopping-day card, and "How did last week go?" once a week ends (PLAN-23).
// Skipping a meal offers to replan the rest of the week (PLAN-22).
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { SlidersIcon } from '../components/icons';
import { Banner, BottomSheet, Button, Card, LinkButton, SectionTitle, SegmentedControl, Tag, useBusy } from '../components/ui';
import { backupDue } from '../data/backup';
import { db } from '../data/db';
import { todayISO, useIngredients, useSettings } from '../data/hooks';
import { pantryRows } from '../data/inventory';
import type { Id, ISODate, PlannedMeal, Recipe } from '../data/schema';
import { CATEGORY_LABEL, categoryOf, mealListGroups, type MealListCategory, type MealListRow } from '../planner/mealList';
import { nextPlanStart, plansAround } from '../planner/plans';
import { planLastDay } from '../planner/weekPrefs';
import { confirmWeek, isMade, OUTCOME_LABEL, outcomeOf, replanFromToday, setOutcome, weekToCheck, type Outcome } from '../planner/week';
import { eatSoonText, fmtDate, OutcomeTag, slotLabel } from './mealText';

const longDate = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function TodayScreen() {
  const settings = useSettings();
  const ings = useIngredients();
  const today = todayISO();
  const data = useLiveQuery(async () => {
    const [around, check, lots] = await Promise.all([plansAround(db, today), weekToCheck(db, today), db.inventoryLots.toArray()]);
    const { now: r, upcoming: next, latest } = around;
    const ids = new Set([...(r?.meals ?? []), ...(next?.meals ?? []), ...(check?.meals ?? [])].map((m) => m.recipeId).filter((x): x is Id => !!x));
    const recipes = new Map((await db.recipes.bulkGet([...ids])).filter((x): x is Recipe => !!x).map((x) => [x.id, x]));
    return { r, next, latest, check, lots, recipes };
  }, [today]);
  const [more, setMore] = useState<PlannedMeal | null>(null);
  const [checking, setChecking] = useState(false);
  const [missed, setMissed] = useState<PlannedMeal | null>(null);   // a meal just skipped: offer a replan
  const { busy, error, run } = useBusy();

  const soon = settings?.expiringSoonDays ?? 3;
  const useSoon = useMemo(() => (data && ings
    ? pantryRows(data.lots, ings.byId, today, soon).filter((r) => r.badge).slice(0, 6) : []), [data, ings, today, soon]);

  if (!data || settings === undefined) return <Header />;
  const due = settings ? backupDue(settings.lastBackupAt, true, today, settings.setupCompletedAt) : false;
  const { r, check, recipes } = data;
  const active = [r, data.next].find((x) => x && x.plan.status !== 'draft') ?? undefined;
  const titleOf = (id?: string) => (id ? recipes.get(id)?.title : undefined) ?? 'A meal';
  const title = (m: PlannedMeal) => titleOf(m.recipeId);
  const left = active ? active.meals.filter((m) => m.outcome === 'planned') : [];
  const groups = mealListGroups(left, titleOf);
  const byId = new Map((active?.meals ?? []).map((m) => [m.id, m]));
  const doneToday = active ? active.meals.filter((m) => m.outcome !== 'planned' && m.outcomeAt === today) : [];
  const mark = (m: PlannedMeal, o: Outcome | 'planned') => run('Saving', async () => {
    await setOutcome(db, m.id, o, today);
    setMissed(o === 'skipped' || o === 'ateOut' ? m : null);
  });

  // Shopping day: a plan starts today, or it's the usual shopping day and no plan already running covers today
  // (a two-week plan skips a shopping day; the day after it ends is the next trip).
  const nextStart = settings ? nextPlanStart(today, settings.shoppingDay, data.latest) : today;
  const shopPlan = r?.plan.startDate === today ? r : undefined;
  const running = !!r && r.plan.startDate < today;
  const shoppingDay = !!settings && (!!shopPlan || (!running && nextStart === today)) && !(shopPlan?.plan.doneShoppingAt);
  const planned = !!shopPlan && shopPlan.plan.status !== 'draft';

  return (
    <>
      <Header />
      <div className="flex flex-col gap-3">
        {due && (
          <Banner tone="info" title="Time for a backup" action={<Link to="/settings" className="font-semibold text-info-ink">Back up</Link>}>
            It’s been over a week. A backup keeps your pantry and recipes safe.
          </Banner>
        )}

        {check && (
          <Banner tone="brand" title="How did last week go?"
            action={<Button variant="secondary" onClick={() => setChecking(true)}>Check</Button>}>
            {`${fmtDate(check.plan.startDate)} – ${fmtDate(planLastDay(check.plan))}: we counted every meal as made. Fix any that weren’t.`}
          </Banner>
        )}

        {shoppingDay && (
          <Card className="p-4" >
            <h2 className="m-0 mb-2 font-display text-xl font-semibold">It’s shopping day</h2>
            <ol className="m-0 mb-3 flex list-none flex-col gap-1.5 p-0 text-[15px]">
              <li className="flex items-center gap-2"><Step n={1} done={planned} /> Check the plan</li>
              <li className="flex items-center gap-2"><Step n={2} done={false} /> Shop</li>
            </ol>
            <LinkButton to={planned ? '/shop' : '/plan'} variant="primary" block>{planned ? 'Go to the shopping list' : 'Check the plan'}</LinkButton>
          </Card>
        )}

        {error && <Banner tone="orange" title="That didn’t work">{error}</Banner>}

        {missed && active && (
          <Banner tone="orange" title={`${slotLabel(missed)} ${missed.outcome === 'ateOut' ? 'out' : 'skipped'}`}
            action={<Button variant="secondary" disabled={!!busy}
              onClick={() => void run('Replanning the rest of the week', async () => { await replanFromToday(db, active.plan.id, today); setMissed(null); })}>Replan</Button>}>
            Replan the rest of the week so nothing goes to waste?
          </Banner>
        )}

        {active ? (
          today < active.plan.startDate ? (
            <EmptyState title="Nothing to eat from the plan yet">{`The next plan starts ${fmtDate(active.plan.startDate)}.`}</EmptyState>
          ) : (
            <>
              {left.length ? (
                <section aria-label="Still to eat this week">
                  <SectionTitle>Still to eat this week · {left.length}</SectionTitle>
                  <p className="m-0 mb-2 text-[13px] text-muted">Eat them in any order. Tick one when it’s made.</p>
                  <div className="flex flex-col gap-2.5">
                    {groups.map((g) => (
                      <Card key={g.category} className="divide-y divide-line-soft">
                        <h3 className="m-0 px-4 pb-1 pt-3 text-[13px] font-semibold text-muted">{g.label} · {g.count}</h3>
                        {g.rows.map((row) => (
                          <LeftRow key={row.key} row={row} title={titleOf(row.recipeId)} busy={!!busy}
                            soon={row.eatSoon ? eatSoonText(row.eatSoon, active.plan.startDate, today) : undefined}
                            onMade={() => void mark(byId.get(row.mealIds[0]!)!, 'made')} onMore={() => setMore(byId.get(row.mealIds[0]!)!)} />
                        ))}
                      </Card>
                    ))}
                  </div>
                </section>
              ) : (
                <EmptyState title="All done">Every meal on this week’s plan is made or settled.</EmptyState>
              )}
              {doneToday.length > 0 && (
                <section aria-label="Done today">
                  <SectionTitle>Done today</SectionTitle>
                  <Card className="divide-y divide-line-soft">
                    {doneToday.map((m) => (
                      <MealRow key={m.id} meal={m} title={title(m)} busy={!!busy}
                        onToggle={() => void mark(m, isMade(m) ? 'planned' : 'made')} onMore={() => setMore(m)} />
                    ))}
                  </Card>
                </section>
              )}
            </>
          )
        ) : !shoppingDay && (
          <EmptyState title="No plan for this week">
            <p className="m-0 mb-3">Plan the week: meals for everyone, using what you have, and a list of only what’s missing.</p>
            <LinkButton to="/plan" variant="primary" block>Go to the week plan</LinkButton>
          </EmptyState>
        )}

        {useSoon.length > 0 && (
          <section aria-label="Use soon">
            <SectionTitle>Use soon</SectionTitle>
            <Card className="divide-y divide-line-soft">
              {useSoon.map((row) => (
                <div key={row.lot.id} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
                  <span className="flex flex-col">
                    <span className="text-[15px] font-semibold">{row.ingredient.name}</span>
                    <span className="text-[13px] text-muted">{row.amount}</span>
                  </span>
                  <Tag tone="orange">{row.badge!.text}</Tag>
                </div>
              ))}
            </Card>
          </section>
        )}
        {busy && <p role="status" className="m-0 text-center text-[13px] text-muted">{busy}…</p>}
      </div>

      <BottomSheet open={!!more} onClose={() => setMore(null)} title={more ? title(more) : ''}>
        {more && (
          <div className="flex flex-col gap-2 pb-2">
            <p className="m-0 text-sm text-muted">{slotLabel(more)}</p>
            {(['made', 'half', 'skipped', 'ateOut'] as Outcome[]).map((o) => (
              <Button key={o} block variant={outcomeOf(more) === o ? 'primary' : 'secondary'} aria-pressed={outcomeOf(more) === o}
                onClick={() => { const m = more; setMore(null); void mark(m, o); }}>
                {OUTCOME_LABEL[o]}
              </Button>
            ))}
            {more.outcome !== 'planned' && (
              <Button block variant="quiet" onClick={() => { const m = more; setMore(null); void mark(m, 'planned'); }}>Undo · not yet</Button>
            )}
            {more.recipeId && (
              <LinkButton to={`/recipes/${more.recipeId}`} state={{ back: '/' }} block>Recipe</LinkButton>
            )}
            <LinkButton to="/plan" block>Swap it on the week plan</LinkButton>
          </div>
        )}
      </BottomSheet>

      {check && <WeekCheck key={check.plan.id} open={checking} meals={check.meals} title={title} today={today}
        onClose={() => setChecking(false)} planId={check.plan.id} />}
    </>
  );
}

function Header() {
  return (
    <ScreenHeader
      eyebrow={longDate.format(new Date(`${todayISO()}T00:00:00Z`))}
      title="Today"
      action={
        <Link to="/settings" aria-label="Settings" className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-card">
          <SlidersIcon />
        </Link>
      }
    />
  );
}

function Step({ n, done }: { n: number; done: boolean }) {
  return (
    <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px] font-bold ${done ? 'bg-brand text-on-brand' : 'border-2 border-control text-muted'}`}>
      {done ? '✓' : n}
    </span>
  );
}

/** A dish still to eat: tick to mark one of its meals made. "×3" when it's eaten more than once. */
function LeftRow({ row, title, soon, busy, onMade, onMore }: {
  row: MealListRow; title: string; soon?: string; busy: boolean; onMade: () => void; onMore: () => void;
}) {
  return (
    <div className="flex min-h-16 items-center gap-2 px-2 py-2" data-testid={`left-${row.key}`}>
      <button type="button" role="checkbox" aria-checked={false} aria-label={`Mark ${title} as made`} disabled={busy} onClick={onMade}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-transparent">
        <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-control text-[15px] font-bold text-transparent">✓</span>
      </button>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] font-semibold">{title}{row.count > 1 && <span className="font-semibold tabular-nums text-muted" aria-label={`${row.count} left`}> ×{row.count}</span>}</span>
        {soon && <span className="text-[13px] font-medium text-orange-ink" data-testid="eat-soon">{soon}</span>}
        {row.leftovers && <span className="flex flex-wrap gap-1.5"><Tag tone="info">Leftovers</Tag></span>}
      </span>
      <button type="button" aria-label={`More options for ${title}`} onClick={onMore} disabled={busy}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-transparent text-xl font-bold text-muted">⋯</button>
    </div>
  );
}

function MealRow({ meal, title, busy, onToggle, onMore }: { meal: PlannedMeal; title: string; busy: boolean; onToggle: () => void; onMore: () => void }) {
  const made = isMade(meal);
  const notMade = meal.outcome === 'skipped' || meal.outcome === 'ateOut';
  return (
    <div className="flex min-h-16 items-center gap-2 px-2 py-2" data-testid={`today-${meal.slotKey}`}>
      <button type="button" role="checkbox" aria-checked={made} aria-label={`Mark ${title} as made`} disabled={busy || notMade} onClick={onToggle}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-transparent">
        <span aria-hidden className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-[15px] font-bold ${made ? 'border-brand-edge bg-brand text-on-brand' : 'border-control text-transparent'}`}>✓</span>
      </button>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[13px] font-semibold text-muted">{slotLabel(meal)}</span>
        <span className={`text-[15px] font-semibold ${made || notMade ? 'text-muted' : ''} ${notMade ? 'line-through' : ''}`}>{title}</span>
        <span className="flex flex-wrap gap-1.5">
          {meal.kind === 'leftover' && <Tag tone="info">Leftovers</Tag>}
          <OutcomeTag meal={meal} />
        </span>
      </span>
      <button type="button" aria-label={`More options for ${title}`} onClick={onMore} disabled={busy}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-transparent text-xl font-bold text-muted">⋯</button>
    </div>
  );
}

/** "How did last week go?": every meal is pre-set to made; fix the ones that weren't, then "Looks right". */
function WeekCheck({ open, meals, title, today, planId, onClose }: {
  open: boolean; meals: PlannedMeal[]; title: (m: PlannedMeal) => string; today: ISODate; planId: Id; onClose: () => void;
}) {
  const [changes, setChanges] = useState<Record<Id, Outcome>>({});
  const { busy: saving, error, run } = useBusy();
  const cats = [...new Set(meals.map(categoryOf))] as MealListCategory[];
  return (
    <BottomSheet open={open} onClose={onClose} title="How did last week go?"
      footer={<Button variant="primary" block disabled={!!saving}
        onClick={() => void run('Saving', async () => { await confirmWeek(db, planId, changes, today); onClose(); })}>{saving ? 'Saving…' : 'Looks right'}</Button>}>
      <p className="m-0 mb-2 text-sm text-muted">Change any meal that didn’t happen. The pantry is put right to match.</p>
      {error && <div className="mb-2"><Banner tone="orange" title="That didn’t save">{error}</Banner></div>}
      {cats.map((c) => (
        <section key={c} aria-label={CATEGORY_LABEL[c]}>
          <SectionTitle>{CATEGORY_LABEL[c]}</SectionTitle>
          <div className="flex flex-col gap-3">
            {meals.filter((m) => categoryOf(m) === c).map((m, i) => (
              <div key={m.id} className="flex flex-col gap-1.5">
                <span className="text-[15px]"><span className="text-muted">{slotLabel(m)} · </span><span className="font-semibold">{title(m)}</span></span>
                <SegmentedControl size="sm" label={`${title(m)}, ${slotLabel(m).toLowerCase()} ${i + 1}`} value={changes[m.id] ?? outcomeOf(m) ?? 'made'}
                  options={[{ value: 'made', label: 'Made' }, { value: 'half', label: 'Half' }, { value: 'skipped', label: 'Didn’t', warn: true }, { value: 'ateOut', label: 'Ate out' }]}
                  onChange={(v) => setChanges((c) => ({ ...c, [m.id]: v }))} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </BottomSheet>
  );
}
