import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomSheet, Button, Card, Empty, Header, LinkButton, SectionTitle, StickyBar } from '../components/ui';
import { ShuffleIcon, SlidersIcon } from '../components/icons';
import { dayIndex, dayLabel, todayISO } from '../dates';
import { db, usePantry, usePlan, useRecipes, useSettings } from '../db';
import { buildPlan, explain, makeContext, rankCandidates } from '../planner';
import { MEAL_LABEL, type Plan, type PlanSlot } from '../types';

const PLAN_DAYS = 7;

export function PlanScreen() {
  const plan = usePlan();
  const recipes = useRecipes();
  const pantry = usePantry();
  const settings = useSettings();
  const [open, setOpen] = useState<PlanSlot | null>(null);

  const ctx = useMemo(
    () => (recipes && pantry && settings ? makeContext(recipes, pantry.map((p) => p.name), settings) : null),
    [recipes, pantry, settings]
  );
  if (plan === undefined || !ctx) return null;

  const save = (slots: PlanSlot[], start = plan?.start ?? todayISO()) =>
    db.plan.put({ id: 'current', start, days: PLAN_DAYS, slots } satisfies Plan);

  const newPlan = async () => {
    if (plan && !confirm('Start a new plan from today? This replaces the current one.')) return;
    await db.transaction('rw', db.plan, db.checked, async () => {
      await save(buildPlan(ctx, PLAN_DAYS), todayISO());
      await db.checked.clear();
    });
  };
  const shuffle = () => plan && save(buildPlan(ctx, plan.days, plan.slots));
  const update = (slot: PlanSlot, change: Partial<PlanSlot>) => {
    if (!plan) return;
    const next = plan.slots.map((s) => (s.day === slot.day && s.meal === slot.meal ? { ...s, ...change } : s));
    void save(next);
    setOpen({ ...slot, ...change });
  };

  if (!plan) {
    return (
      <>
        <Header title="Plan"><SettingsLink /></Header>
        <Empty title="No plan yet">
          <p className="m-0 text-[15px] text-muted">
            Plan a week of {settings!.meals.map((m) => MEAL_LABEL[m].toLowerCase()).join(', ')} for {settings!.people}. It picks recipes that use what's in your pantry and share ingredients, so the shopping list stays short.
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
      <div className="flex flex-col gap-3">
        {days.map((d) => {
          const slots = plan.slots.filter((s) => s.day === d);
          return (
            <Card key={d} className={`px-4 py-3 ${d < today ? 'opacity-60' : ''}`}>
              <SectionTitle className="mb-1">{d === today ? `Today · ${dayLabel(plan.start, d)}` : dayLabel(plan.start, d)}</SectionTitle>
              <ul className="m-0 list-none p-0">
                {slots.map((s) => (
                  <li key={s.meal}>
                    <button type="button" onClick={() => setOpen(s)}
                      className="flex min-h-11 w-full items-center gap-3 border-0 border-t border-line-soft bg-transparent py-2 text-left text-ink first:border-t-0">
                      <span className="w-[72px] shrink-0 text-[13px] text-muted">{MEAL_LABEL[s.meal]}</span>
                      <span className="flex-1 text-[15px] font-medium">{title(s.recipeId) ?? <span className="text-muted">Nothing planned</span>}</span>
                      {s.kept && <span className="rounded-full bg-brand-tint px-2 py-0.5 text-[12px] font-semibold text-brand-ink">Kept</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
      <StickyBar>
        <Button className="flex-1" onClick={() => void shuffle()}><ShuffleIcon /> Shuffle the rest</Button>
        <Button variant="primary" className="flex-1" onClick={() => void newPlan()}>New plan</Button>
      </StickyBar>

      <BottomSheet open={!!open} onClose={() => setOpen(null)} title={open ? `${MEAL_LABEL[open.meal]} · ${dayLabel(plan.start, open.day)}` : ''}>
        {open && (
          <div className="flex flex-col gap-3">
            <p className="m-0 font-display text-lg font-semibold">{title(open.recipeId) ?? 'Nothing planned'}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant={open.kept ? 'primary' : 'secondary'} aria-pressed={open.kept} onClick={() => update(open, { kept: !open.kept })}>
                {open.kept ? '✓ Kept' : 'Keep this'}
              </Button>
              {open.recipeId && ctx.recipes.has(open.recipeId) && <LinkButton to={`/recipes/${open.recipeId}`}>Recipe</LinkButton>}
              {open.recipeId && <Button variant="danger" onClick={() => update(open, { recipeId: null, kept: true })}>Skip this meal</Button>}
            </div>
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
          </div>
        )}
      </BottomSheet>
    </>
  );
}

const SettingsLink = () => (
  <Link to="/settings" aria-label="Settings" className="flex h-11 w-11 items-center justify-center rounded-full text-ink"><SlidersIcon /></Link>
);
