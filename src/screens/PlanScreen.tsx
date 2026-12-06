import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomSheet, Button, Card, Empty, Header, LinkButton, SectionTitle, StickyBar } from '../components/ui';
import { ShuffleIcon, SlidersIcon } from '../components/icons';
import { dayIndex, dayLabel, todayISO } from '../dates';
import { db, usePantry, usePlan, usePrices, useRecipes, useSettings } from '../db';
import { cook, makePrices, shoppingList } from '../kitchen';
import { buildPlan, dollars, explain, makeContext, planUses, rankCandidates, scaleOf } from '../planner';
import { MEAL_LABEL, type Plan, type PlanSlot } from '../types';

const PLAN_DAYS = 7;

export function PlanScreen() {
  const plan = usePlan();
  const recipes = useRecipes();
  const pantry = usePantry();
  const settings = useSettings();
  const priceRows = usePrices();
  const [open, setOpen] = useState<PlanSlot | null>(null);

  const prices = useMemo(() => makePrices(priceRows ?? []), [priceRows]);
  const ctx = useMemo(
    () => (recipes && pantry && settings ? makeContext(recipes, pantry, settings, prices, plan?.start ?? todayISO()) : null),
    [recipes, pantry, settings, prices, plan?.start]
  );
  const toBuy = useMemo(() => {
    if (!plan || !ctx || !pantry) return null;
    const lines = shoppingList(planUses(plan.slots, ctx), pantry, prices);
    return { cents: lines.reduce((t, l) => t + (l.cents ?? 0), 0), unpriced: lines.filter((l) => l.cents === undefined).length, count: lines.length };
  }, [plan, ctx, pantry, prices]);
  if (plan === undefined || !ctx || !settings) return null;

  const newPlan = async () => {
    if (plan && !confirm('Start a new plan from today? This replaces the current one.')) return;
    const start = todayISO();
    const fresh = makeContext([...ctx.recipes.values()], pantry!, settings, prices, start);
    await db.transaction('rw', db.plan, db.checked, async () => {
      await db.plan.put({ id: 'current', start, days: PLAN_DAYS, slots: buildPlan(fresh, PLAN_DAYS) } satisfies Plan);
      await db.checked.clear();
    });
  };
  const savePlan = (slots: PlanSlot[]) => db.plan.put({ ...plan!, slots });
  const shuffle = () => plan && savePlan(buildPlan(ctx, plan.days, plan.slots));
  const change = (slot: PlanSlot, patch: Partial<PlanSlot>) =>
    plan!.slots.map((s) => (s.day === slot.day && s.meal === slot.meal ? { ...s, ...patch } : s));
  const update = (slot: PlanSlot, patch: Partial<PlanSlot>) => {
    void savePlan(change(slot, patch));
    setOpen({ ...slot, ...patch });
  };
  const cookIt = async (slot: PlanSlot) => {
    const recipe = slot.recipeId ? ctx.recipes.get(slot.recipeId) : undefined;
    if (!recipe) return;
    await db.transaction('rw', db.pantry, db.plan, async () => {
      const { update: changed, remove } = cook(ctx.parts.get(recipe.id) ?? [], scaleOf(recipe, settings), await db.pantry.toArray());
      await db.pantry.bulkPut(changed);
      await db.pantry.bulkDelete(remove);
      await savePlan(change(slot, { cooked: true, kept: true }));
    });
    setOpen({ ...slot, cooked: true, kept: true });
  };

  if (!plan) {
    return (
      <>
        <Header title="Plan"><SettingsLink /></Header>
        <Empty title="No plan yet">
          <p className="m-0 text-[15px] text-muted">
            Plan a week of {settings.meals.map((m) => MEAL_LABEL[m].toLowerCase()).join(', ')} for {settings.people}. It keeps the shopping bill low by using what's in your pantry first, and food that's about to go off before anything else.
          </p>
          <Button variant="primary" onClick={() => void newPlan()}>Plan my week</Button>
        </Empty>
      </>
    );
  }

  const today = dayIndex(plan.start);
  const days = Array.from({ length: plan.days }, (_, d) => d);
  const title = (id: string | null) => (id ? ctx.recipes.get(id)?.title : undefined);

  return (
    <>
      <Header title="Plan"><SettingsLink /></Header>
      {toBuy && (
        <Link to="/shop" className="mb-3 flex items-center justify-between rounded-card bg-linear-to-br from-[#A8D8FB] to-[#5AAEF2] px-5 py-4 text-on-brand no-underline shadow-hero">
          <span className="flex flex-col">
            <span className="text-[13px] font-semibold">Still to buy</span>
            <span className="font-display text-[28px] font-bold leading-tight">{toBuy.count ? `About ${dollars(toBuy.cents)}` : 'Nothing'}</span>
            {toBuy.unpriced > 0 && <span className="text-[12px]">plus {toBuy.unpriced} item{toBuy.unpriced === 1 ? '' : 's'} with no price</span>}
          </span>
          <span className="text-[14px] font-semibold">{toBuy.count} item{toBuy.count === 1 ? '' : 's'} ›</span>
        </Link>
      )}
      <div className="flex flex-col gap-3">
        {days.map((d) => (
          <Card key={d} className={`px-4 py-3 ${d < today ? 'opacity-60' : ''}`}>
            <SectionTitle className="mb-1">{d === today ? `Today · ${dayLabel(plan.start, d)}` : dayLabel(plan.start, d)}</SectionTitle>
            <ul className="m-0 list-none p-0">
              {plan.slots.filter((s) => s.day === d).map((s) => (
                <li key={s.meal}>
                  <button type="button" onClick={() => setOpen(s)}
                    className="flex min-h-11 w-full items-center gap-3 border-0 border-t border-line-soft bg-transparent py-2 text-left text-ink first:border-t-0">
                    <span className="w-[72px] shrink-0 text-[13px] text-muted">{MEAL_LABEL[s.meal]}</span>
                    <span className={`flex-1 text-[15px] font-medium ${s.cooked ? 'text-muted' : ''}`}>{title(s.recipeId) ?? <span className="text-muted">Nothing planned</span>}</span>
                    {s.cooked ? <Tag>✓ Cooked</Tag> : s.kept && s.recipeId ? <Tag>Kept</Tag> : null}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      <StickyBar>
        <Button className="flex-1" onClick={() => void shuffle()}><ShuffleIcon /> Shuffle the rest</Button>
        <Button variant="primary" className="flex-1" onClick={() => void newPlan()}>New plan</Button>
      </StickyBar>

      <BottomSheet open={!!open} onClose={() => setOpen(null)} title={open ? `${MEAL_LABEL[open.meal]} · ${dayLabel(plan.start, open.day)}` : ''}>
        {open && (
          <div className="flex flex-col gap-3">
            <p className="m-0 font-display text-lg font-semibold">{title(open.recipeId) ?? 'Nothing planned'}</p>
            {open.cooked ? (
              <p className="m-0 text-[15px] text-muted">✓ Cooked. Its ingredients came out of the pantry.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {open.recipeId && <Button variant="primary" onClick={() => void cookIt(open)}>Cooked it</Button>}
                <Button variant={open.kept ? 'primary' : 'secondary'} aria-pressed={open.kept} onClick={() => update(open, { kept: !open.kept })}>
                  {open.kept ? '✓ Kept' : 'Keep this'}
                </Button>
                {open.recipeId && <Button variant="danger" onClick={() => update(open, { recipeId: null, kept: true })}>Skip this meal</Button>}
              </div>
            )}
            {open.recipeId && ctx.recipes.has(open.recipeId) && <LinkButton to={`/recipes/${open.recipeId}`} className="self-start">See the recipe</LinkButton>}
            {!open.cooked && (
              <>
                <SectionTitle className="mb-0 mt-2">Swap for</SectionTitle>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {rankCandidates(open, plan.slots, ctx).filter((c) => c.recipe.id !== open.recipeId).slice(0, 8).map((c) => (
                    <li key={c.recipe.id}>
                      <button type="button" onClick={() => update(open, { recipeId: c.recipe.id, kept: true })}
                        className="flex w-full flex-col items-start gap-0.5 rounded-2xl border border-line bg-surface px-4 py-2.5 text-left text-ink shadow-card">
                        <span className="text-[15px] font-medium">{c.recipe.favorite ? '★ ' : ''}{c.recipe.title}</span>
                        <span className="text-[13px] text-muted">{explain(c)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </BottomSheet>
    </>
  );
}

const Tag = ({ children }: { children: string }) => (
  <span className="shrink-0 rounded-full bg-brand-tint px-2 py-0.5 text-[12px] font-semibold text-brand-ink">{children}</span>
);

const SettingsLink = () => (
  <Link to="/settings" aria-label="Settings" className="flex h-11 w-11 items-center justify-center rounded-full text-ink"><SlidersIcon /></Link>
);
