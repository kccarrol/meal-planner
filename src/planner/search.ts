// Finding a plan (PLAN §4.6): restarts of a greedy build, random local search and a full sweep, within a time budget.
// Seeded: the same input gives the same plan.
import type { MealType } from '../data/schema';
import type { Evaluation, Option, PlanResult, PlannerInput } from './types';
import { type Assignment, type Ctx, GREEDY_PRUNE_ABOVE, GREEDY_RANDOM, GREEDY_TOP, prepare } from './context';
import { evaluate } from './evaluate';
import { describe } from './explain';

/** mulberry32: small, fast, seeded. */
export function rng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const BUILD_ORDER: MealType[] = ['dinner', 'lunch', 'breakfast', 'snack'];

/** With many recipes, the greedy build scores the cheapest-looking ones, leftovers, and a few at random. */
function greedyCandidates(ctx: Ctx, key: string, rand: () => number): Option[] {
  const all = ctx.candidates.get(key)!;
  if (all.length <= GREEDY_PRUNE_ABOVE) return shuffle(all, rand);
  const recipes = all.filter((o): o is Extract<Option, { type: 'recipe' }> => o.type === 'recipe');
  const sorted = [...recipes].sort((x, y) => ctx.roughCost.get(x.recipeId)! - ctx.roughCost.get(y.recipeId)!);
  const top = sorted.slice(0, GREEDY_TOP);
  const rest = shuffle(sorted.slice(GREEDY_TOP), rand).slice(0, GREEDY_RANDOM);
  return shuffle([...top, ...rest, ...all.filter((o) => o.type === 'leftover')], rand);
}

export function plan(input: PlannerInput): PlanResult {
  const now = input.now ?? (() => performance.now());
  const t0 = now();
  const budget = input.timeBudgetMs ?? 2000;
  const ctx = prepare(input);
  const rand = rng(input.seed);
  const locked = input.locked ?? {};

  let iterations = 0;
  let firstPlanMs = 0;
  const free = ctx.slots.filter((x) => !(x.key in locked) && (ctx.candidates.get(x.key)?.length ?? 0) > 1);
  const timeLeft = () => now() - t0 < budget;
  let best: Assignment | undefined, bestEval: Evaluation | undefined;

  // Restarts until the time budget runs out: greedy build, random local search, then a full sweep.
  // The first restart always completes its build, so a plan exists even with a tiny budget.
  for (let restart = 0; restart === 0 || timeLeft(); restart++) {
    // Greedy build (PLAN §4.6 step 3): dinners first, then lunches (leftovers first), breakfasts, snacks.
    const a: Assignment = new Map(Object.entries(locked).filter(([k]) => ctx.slotByKey.has(k)));
    for (const mt of BUILD_ORDER) {
      for (const slot of ctx.slots.filter((x) => x.mealType === mt && !a.has(x.key))) {
        // First restart: pure greedy. Later restarts: random pick among the 3 best (GRASP), so they explore other plans.
        const scored: [Option, number][] = [];
        for (const c of greedyCandidates(ctx, slot.key, rand)) {
          a.set(slot.key, c);
          scored.push([c, evaluate(ctx, a, false).score]);
          iterations++;
        }
        scored.sort((x, y) => x[1] - y[1]);
        const top = restart === 0 ? 1 : Math.min(3, scored.length);
        const pick = scored[Math.floor(rand() * top)]?.[0];
        if (pick) a.set(slot.key, pick); else a.delete(slot.key);
      }
    }

    // Random local search: single-slot changes, with occasional 2-slot kicks to escape plateaus.
    let cur = evaluate(ctx, a, true);
    if (restart === 0) firstPlanMs = now() - t0;
    let sinceImprove = 0;
    while (free.length && timeLeft() && sinceImprove < 1500) {
      const kick = sinceImprove > 200 && rand() < 0.3;
      const undo: [string, Option | undefined][] = [];
      for (let k = 0; k < (kick ? 2 : 1); k++) {
        const slot = free[Math.floor(rand() * free.length)]!;
        const cands = ctx.candidates.get(slot.key)!;
        undo.push([slot.key, a.get(slot.key)]);
        a.set(slot.key, cands[Math.floor(rand() * cands.length)]!);
      }
      const e = evaluate(ctx, a, true);
      iterations++;
      if (e.score < cur.score - 1e-9) { cur = e; sinceImprove = 0; }
      else if (e.score <= cur.score + 1e-9 || (kick && e.score < cur.score + 50)) { cur = e; sinceImprove++; }
      else { for (const [k, o] of undo.reverse()) { if (o) a.set(k, o); else a.delete(k); } sinceImprove++; }
    }

    // Full sweep: try every candidate in every slot until nothing improves (a true local optimum).
    let improved = true;
    while (improved && timeLeft()) {
      improved = false;
      for (const slot of free) {
        if (!timeLeft()) break;
        const keep = a.get(slot.key);
        for (const c of ctx.candidates.get(slot.key)!) {
          a.set(slot.key, c);
          const e = evaluate(ctx, a, true);
          iterations++;
          if (e.score < cur.score - 1e-9) { cur = e; improved = true; break; }
          if (keep) a.set(slot.key, keep); else a.delete(slot.key);
        }
      }
    }

    if (!bestEval || cur.score < bestEval.score - 1e-9) { best = new Map(a); bestEval = cur; }
  }

  const meals = describe(ctx, best!, bestEval!);
  return { ok: bestEval!.violations.length === 0, meals, evaluation: bestEval!, iterations, elapsedMs: now() - t0, firstPlanMs };
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
