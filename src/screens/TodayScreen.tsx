// Today (DESIGN §4): the plan's meals still to make, in any order, with one tap to mark one made; what to use up soon;
// the shopping-day card; and "How did it go?" once a plan ends (PLAN-23). Skipping a meal offers to replan the rest.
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
import { nextPlanStart, plansAround } from '../planner/plans';
import { CATEGORY_LABEL, categoryOf, mealListGroups } from '../planner/mealList';
import { confirmWeek, OUTCOME_LABEL, outcomeOf, replanFromToday, setOutcome, weekToCheck, type Outcome } from '../planner/week';
import { mealOrder, planSpan, slotLabel } from './mealText';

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
  const title = (m: PlannedMeal) => (m.recipeId ? recipes.get(m.recipeId)?.title : undefined) ?? 'A meal';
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
          <Banner tone="brand" title="How did it go?"
            action={<Button variant="secondary" onClick={() => setChecking(true)}>Check</Button>}>
            {`${planSpan(check.plan)} is over. Anything you didn’t tick counts as made: fix any that weren’t.`}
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
          <ToMake meals={active.meals} recipes={recipes} busy={!!busy}
            onMade={(m) => void mark(m, 'made')} onMore={setMore} />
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

/**
 * The plan's meals by kind, each dish once with how many are left. The tick marks the next one made; ⋯ has the rest
 * (Made half, Didn't make it, We ate out, the recipe). Made meals fold into a count.
 */
function ToMake({ meals, recipes, busy, onMade, onMore }: {
  meals: PlannedMeal[]; recipes: Map<Id, Recipe>; busy: boolean; onMade: (m: PlannedMeal) => void; onMore: (m: PlannedMeal) => void;
}) {
  const titleOf = (id?: string) => (id ? recipes.get(id)?.title : undefined) ?? 'A meal';
  const groups = useMemo(() => mealListGroups(meals, titleOf), [meals, recipes]);
  const byId = new Map(meals.map((m) => [m.id, m]));
  const left = meals.filter((m) => m.outcome === 'planned').length;
  if (!left) {
    return <EmptyState title="Every meal is done">Nice work. Plan the next lot when you’re ready to shop.</EmptyState>;
  }
  return (
    <section aria-label="Meals to make">
      <SectionTitle>Meals to make · {left} left</SectionTitle>
      <div className="flex flex-col gap-3">
        {groups.map((g) => {
          const rows = g.rows.filter((r) => r.done < r.count);
          if (!rows.length) return null;
          return (
            <Card key={g.category} className="divide-y divide-line-soft">
              <p className="m-0 px-4 py-2 text-[13px] font-semibold text-muted">{g.label}</p>
              {rows.map((row) => {
                const next = byId.get(row.mealIds[0]!)!;
                const title = titleOf(row.recipeId);
                const n = row.count - row.done;
                return (
                  <div key={row.key} className="flex min-h-16 items-center gap-2 px-2 py-2" data-testid={`tomake-${row.key}`}>
                    <button type="button" aria-label={`Mark ${title} as made`} disabled={busy} onClick={() => onMade(next)}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-transparent">
                      <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-control text-[15px] font-bold text-transparent">✓</span>
                    </button>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[15px] font-semibold">{title}</span>
                      {(row.leftovers || n > 1 || row.done > 0) && (
                        <span className="text-[13px] text-muted">
                          {[row.leftovers ? 'Leftovers' : '', n > 1 ? `${n} left` : '', row.done ? `${row.done} done` : ''].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </span>
                    <button type="button" aria-label={`More options for ${title}`} onClick={() => onMore(next)} disabled={busy}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-transparent text-xl font-bold text-muted">⋯</button>
                  </div>
                );
              })}
            </Card>
          );
        })}
      </div>
    </section>
  );
}

/** "How did it go?": every meal not marked is pre-set to made; fix the ones that weren't, then "Looks right". */
function WeekCheck({ open, meals, title, today, planId, onClose }: {
  open: boolean; meals: PlannedMeal[]; title: (m: PlannedMeal) => string; today: ISODate; planId: Id; onClose: () => void;
}) {
  const [changes, setChanges] = useState<Record<Id, Outcome>>({});
  const { busy: saving, error, run } = useBusy();
  const sorted = [...meals].sort((a, b) => mealOrder(a) - mealOrder(b) || title(a).localeCompare(title(b)));
  const kinds = [...new Set(sorted.map(categoryOf))];
  return (
    <BottomSheet open={open} onClose={onClose} title="How did it go?"
      footer={<Button variant="primary" block disabled={!!saving}
        onClick={() => void run('Saving', async () => { await confirmWeek(db, planId, changes, today); onClose(); })}>{saving ? 'Saving…' : 'Looks right'}</Button>}>
      <p className="m-0 mb-2 text-sm text-muted">Change any meal that didn’t happen. The pantry is put right to match.</p>
      {error && <div className="mb-2"><Banner tone="orange" title="That didn’t save">{error}</Banner></div>}
      {kinds.map((k) => (
        <section key={k} aria-label={CATEGORY_LABEL[k]}>
          <SectionTitle>{CATEGORY_LABEL[k]}</SectionTitle>
          <div className="flex flex-col gap-3">
            {sorted.filter((m) => categoryOf(m) === k).map((m, i) => (
              <div key={m.id} className="flex flex-col gap-1.5">
                <span className="text-[15px] font-semibold">{title(m)}{m.kind === 'leftover' ? <span className="font-normal text-muted"> · leftovers</span> : null}</span>
                <SegmentedControl size="sm" label={`${title(m)}, ${CATEGORY_LABEL[k]} ${i + 1}`} value={changes[m.id] ?? outcomeOf(m) ?? 'made'}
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
