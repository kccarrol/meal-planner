// Plans in words and alternatives: what each meal is and why, a fixed plan's score, and swap choices for one slot.
import type { Ingredient, SwapGroup } from '../data/schema';
import { dayName } from '../domain/dates';
import { hazardsForAge } from '../domain/nutrition';
import { isYoung } from '../domain/portions';
import type { Evaluation, Option, PlanResult, PlannedSlot, PlannerInput, Side } from './types';
import { type Assignment, type Ctx, prepare, recipeOf, rootSlot, slotServings } from './context';
import { evaluate } from './evaluate';
import { lineCandidates } from './swaps';
const sideText = (x: Side, ing: Ingredient) =>
  ing.baseUnit === 'count' ? `${x.name} on the side` : ing.baseUnit === 'ml' ? `a glass of ${x.name}` : `${x.name} on the side`;

export function describe(ctx: Ctx, a: Assignment, e: Evaluation): PlannedSlot[] {
  const out: PlannedSlot[] = [];
  const leftoverTakers = new Map<string, string[]>();
  for (const [k, o] of a) {
    if (o.type !== 'leftover') continue;
    const root = rootSlot(a, k);
    if (root) leftoverTakers.set(root, [...(leftoverTakers.get(root) ?? []), k]);
  }
  for (const slot of ctx.slots) {
    const raw = a.get(slot.key);
    const rid = recipeOf(a, slot.key);
    if (!raw || !rid) continue;
    // a leftover names the meal where it was cooked, even when it is a leftover of a batch lunch
    const root = rootSlot(a, slot.key)!;
    const rootOpt = a.get(root)!;
    const o: Option = raw.type !== 'leftover' ? raw : rootOpt.type === 'cooked' ? rootOpt : { type: 'leftover', fromSlot: root };
    const r = ctx.recipes.get(rid)!;
    const f = ctx.facts.get(rid)!;
    const eaten = e.portions.get(slot.key);
    const portions = slot.people.map((p) => ({ personId: p.id, servings: eaten?.get(p.id) ?? slotServings(p, slot, Math.max(1, f.perServing.kcal)) }))
      .filter((x) => x.servings > 0);       // someone whose day is already full skips the snack
    const own = portions.reduce((x, y) => x + y.servings, 0);
    const parts: string[] = [];
    if (o.type === 'leftover') parts.push(`made ${dayName(ctx.slotByKey.get(o.fromSlot)!.date)}`);
    if (o.type === 'cooked') parts.push(`made ${dayName(o.madeOn)}, already in the fridge`);
    const exp = e.usedExpiring.get(slot.key);
    if (exp?.length) parts.push(`uses ${exp.join(', ')} before it goes off`);
    const takers = leftoverTakers.get(slot.key);
    if (takers?.length) parts.push(`makes ${takers.length} more lunch${takers.length > 1 ? 'es' : ''}`);
    parts.push(o.type !== 'recipe' ? (slot.packed ? 'pack it' : 'reheat') : `${r.activeMin} min`);
    // the vegetable or fruit picked for "or any …" lines (leftovers have what the meal they came from had)
    const swaps = e.swaps.get(root) ?? [];
    const swapped = new Set<string>();
    for (const x of swaps) {
      const line = ctx.lines.get(rid)?.find((l) => l.id === x.lineId);
      if (line?.ingredientId) swapped.add(line.ingredientId);
      parts.push(`with ${x.name} as the ${line?.swap === 'fruit' ? 'fruit' : 'vegetable'}${x.chosen ? ' (your choice)' : ''}`);
    }
    const side = e.sides.get(slot.key);
    if (side) parts.push(`with ${sideText(side, ctx.ingredients.get(side.ingredientId)!)}`);
    if (e.vegSides.has(slot.key)) parts.push('with a frozen-veg side');
    if (slot.daycare) parts.push('nut-free');

    const prepNotes: string[] = [];
    for (const kid of slot.people.filter(isYoung)) {
      // a flexible line's default isn't served; the picked vegetable or fruit is
      const picked = swaps.map((x) => ctx.ingredients.get(x.ingredientId)!)
        .filter((i) => i.youngChildHazard !== 'none').map((i) => ({ ingredientId: i.id, level: i.youngChildHazard, note: i.hazardNote }));
      const kept = hazardsForAge(f, ctx.ingredients, kid.ageYears ?? 99).filter((h) => !swapped.has(h.ingredientId));
      for (const h of [...kept, ...picked]) {
        if (h.level !== 'prepare') continue;
        const ing = ctx.ingredients.get(h.ingredientId)!;
        const note = `${ing.name[0]!.toUpperCase()}${ing.name.slice(1)}: ${(h.note ?? 'prepare it safely for small children').replace(/\.$/, '')}.`;
        if (!prepNotes.includes(note)) prepNotes.push(note);
      }
      if (r.tags.includes('spicy')) {
        const note = 'Set aside the child’s portion before adding any heat.';
        if (!prepNotes.includes(note)) prepNotes.push(note);
      }
    }
    out.push({
      slot, option: o, recipeId: rid, servings: own, portions, prepNotes, explanation: parts.join(' · '),
      ...(side ? { side } : {}),
      ...(o.type === 'recipe' && swaps.length ? { swaps } : {})
    });
  }
  return out;
}

/** Scores and describes a plan exactly as given (after a swap), with no search. Slots left out stay empty. */
export function planFixed(input: PlannerInput, assignment: Record<string, Option>): PlanResult {
  const t0 = (input.now ?? (() => performance.now()))();
  const ctx = prepare(input);
  const a: Assignment = new Map(Object.entries(assignment).filter(([k]) => ctx.slotByKey.has(k)));
  const e = evaluate(ctx, a, true);
  const elapsed = (input.now ?? (() => performance.now()))() - t0;
  return { ok: e.violations.length === 0, meals: describe(ctx, a, e), evaluation: e, iterations: 1, elapsedMs: elapsed, firstPlanMs: elapsed };
}

export type HealthWord = 'Healthier' | 'About the same' | 'Less healthy';

export interface SwapOption {
  option: Option;
  recipeId: string;
  cashDeltaCents: number;          // + costs more at the till, − saves
  scoreDelta: number;              // the planner's own measure (lower is better)
  health: HealthWord;
  meal: PlannedSlot;               // how the meal reads after the swap (portions, explanation)
}

/**
 * The best replacements for one meal (Swap sheet, DESIGN §4): every other candidate is tried in the slot and the whole
 * week re-scored, since a swap changes leftovers, shopping and the rest of the day. Replacements that would break a
 * rule the plan keeps now are left out.
 */
export function swapOptions(input: PlannerInput, assignment: Record<string, Option>, slotKey: string, limit = 4): SwapOption[] {
  const ctx = prepare(input);
  const a: Assignment = new Map(Object.entries(assignment).filter(([k]) => ctx.slotByKey.has(k)));
  const base = evaluate(ctx, a, true);
  const avg = (e: Evaluation) => e.dayScores.reduce((x, y) => x + y, 0) / Math.max(1, e.dayScores.length);
  const baseHealth = avg(base);
  const current = a.get(slotKey);
  const currentRecipe = recipeOf(a, slotKey);
  const out: SwapOption[] = [];
  for (const c of ctx.candidates.get(slotKey) ?? []) {
    if (current && JSON.stringify(c) === JSON.stringify(current)) continue;
    if (c.type === 'leftover' && rootSlot(a, c.fromSlot) === undefined) continue;
    a.set(slotKey, c);
    const rid = recipeOf(a, slotKey);
    if (!rid || rid === currentRecipe) continue;
    const e = evaluate(ctx, a, true);
    if (e.violations.length > base.violations.length) continue;
    const dh = avg(e) - baseHealth;
    const meal = describe(ctx, a, e).find((m) => m.slot.key === slotKey);
    if (!meal) continue;
    out.push({
      option: c, recipeId: rid, cashDeltaCents: e.cashCents - base.cashCents, scoreDelta: e.score - base.score,
      health: dh >= 1 ? 'Healthier' : dh <= -1 ? 'Less healthy' : 'About the same', meal
    });
  }
  if (current) a.set(slotKey, current); else a.delete(slotKey);
  // one row per recipe: the better of cooking it fresh or eating it as leftovers
  const best = new Map<string, SwapOption>();
  for (const o of out) if (!best.has(o.recipeId) || o.scoreDelta < best.get(o.recipeId)!.scoreDelta) best.set(o.recipeId, o);
  return [...best.values()].sort((x, y) => x.scoreDelta - y.scoreDelta).slice(0, limit);
}

export interface LineSwapChoice {
  ingredientId: string;
  name: string;
  have: boolean;                   // some is in the pantry and still good on the day
  cashDeltaCents: number;          // + costs more at the till than the current pick, − saves
}

/** One "or any vegetable/fruit" line of a meal, with what's in it now and everything it could use instead. */
export interface LineSwapChoices {
  lineId: string;
  rawText: string;
  group: SwapGroup;
  currentId: string;
  chosen: boolean;                 // the household picked the current one (else the planner did)
  options: LineSwapChoice[];       // cheapest first, the current pick included
}

/**
 * The vegetable or fruit choices for a meal cooked at this slot (the meal sheet's "Change"), each priced against the
 * whole week as it stands, since a pick changes what's bought and what's left in the pantry for other meals.
 */
export function lineSwapOptions(input: PlannerInput, assignment: Record<string, Option>, slotKey: string): LineSwapChoices[] {
  const ctx = prepare(input);
  const a: Assignment = new Map(Object.entries(assignment).filter(([k]) => ctx.slotByKey.has(k)));
  const rid = a.get(slotKey)?.type === 'recipe' ? recipeOf(a, slotKey) : undefined;
  const lines = rid ? ctx.swapLines.get(rid) : undefined;
  const slot = ctx.slotByKey.get(slotKey);
  if (!lines || !slot) return [];
  const base = evaluate(ctx, a, true);
  const now = base.swaps.get(slotKey) ?? [];
  const original = ctx.input.chosenSwaps;
  const out: LineSwapChoices[] = [];
  for (const l of lines) {
    const cur = now.find((x) => x.lineId === l.id);
    if (!cur) continue;
    const options: LineSwapChoice[] = [];
    for (const c of lineCandidates(ctx, l, slot)) {
      let cash = base.cashCents;
      if (c.id !== cur.ingredientId) {
        ctx.input.chosenSwaps = { ...original, [slotKey]: { ...original?.[slotKey], [l.id]: c.id } };
        cash = evaluate(ctx, a, true).cashCents;
      }
      const have = (ctx.swapStock.get(c.id) ?? []).some((x) => x.grams > 1e-6 && x.expires >= slot.date);
      options.push({ ingredientId: c.id, name: c.name, have, cashDeltaCents: cash - base.cashCents });
    }
    ctx.input.chosenSwaps = original;
    options.sort((x, y) => x.cashDeltaCents - y.cashDeltaCents || x.name.localeCompare(y.name));
    out.push({ lineId: l.id, rawText: l.rawText, group: l.swap!, currentId: cur.ingredientId, chosen: !!cur.chosen, options });
  }
  return out;
}
