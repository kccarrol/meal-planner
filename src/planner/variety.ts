// Variety, favorites and house rules (PLAN §4.9, DESIGN §4a): the part of a plan's score that is about which dishes
// appear how often, not about cost or nutrition.
import type { SlotDef, Violation } from './types';
import { type Assignment, type Ctx, EASY_NIGHT_MAX_MIN, perPlan, recipeOf } from './context';

/** Cents added for repetition (less for favorites), and the house rules a plan breaks. */
export function varietyAndRules(ctx: Ctx, a: Assignment, complete: boolean): { cents: number; violations: Violation[] } {
  const violations: Violation[] = [];
  // weekly limits, scaled to the plan's length
  const v = {
    ...ctx.v,
    dinnerMaxPerWeek: perPlan(ctx, ctx.v.dinnerMaxPerWeek), breakfastMaxPerWeek: perPlan(ctx, ctx.v.breakfastMaxPerWeek),
    daycareLunchMaxPerWeek: perPlan(ctx, ctx.v.daycareLunchMaxPerWeek), snackMaxPerWeek: perPlan(ctx, ctx.v.snackMaxPerWeek),
    recipeAppearancesFree: perPlan(ctx, ctx.v.recipeAppearancesFree), favoriteMaxUsesPerWeek: perPlan(ctx, ctx.v.favoriteMaxUsesPerWeek)
  };
  let variety = 0;
  const count = (pred: (x: SlotDef) => boolean) => {
    const m = new Map<string, number>();
    for (const slot of ctx.slots) {
      const o = a.get(slot.key);
      if (o?.type === 'recipe' && pred(slot)) m.set(o.recipeId, (m.get(o.recipeId) ?? 0) + 1);
    }
    return m;
  };
  // The weekly dinner cap is a hard rule: a soft penalty lost to the cost of buying a second dinner's ingredients,
  // and an empty pantry then gave the same two dinners all week (found on the real catalog in M2b).
  for (const [rid, n] of count((x) => x.mealType === 'dinner')) {
    if (n > v.dinnerMaxPerWeek) violations.push({ rule: 'dinnerRepeat', message: `${ctx.recipes.get(rid)!.title} would be cooked for dinner ${n} times (limit ${v.dinnerMaxPerWeek})` });
  }
  for (const n of count((x) => x.mealType === 'breakfast').values()) variety += Math.max(0, n - v.breakfastMaxPerWeek) * v.extraRepeatPenaltyCents.breakfast;
  for (const n of count((x) => x.daycare).values()) variety += Math.max(0, n - v.daycareLunchMaxPerWeek) * v.extraRepeatPenaltyCents.daycareLunch;
  for (const n of count((x) => x.mealType === 'snack' && !x.smoothie).values()) variety += Math.max(0, n - v.snackMaxPerWeek) * v.snackRepeatPenaltyCents;
  // Every time a dish is eaten, whatever the meal and leftovers included: muffins for breakfast and snack, fried rice
  // for dinner and five lunches. Each appearance past the free allowance costs a little more than the one before.
  const appearances = new Map<string, number>();
  for (const slot of ctx.slots) {
    const rid = recipeOf(a, slot.key);
    if (rid) appearances.set(rid, (appearances.get(rid) ?? 0) + 1);
  }
  for (const n of appearances.values()) {
    const extra = Math.max(0, n - v.recipeAppearancesFree);
    variety += (v.recipeAppearancePenaltyCents * extra * (extra + 1)) / 2;
  }
  // the same dish twice in one day (leftovers included), e.g. fried rice for lunch and dinner
  for (let d = 0; d < ctx.days; d++) {
    const seen = new Map<string, number>();
    for (const slot of ctx.slots) {
      if (slot.day !== d) continue;
      const rid = recipeOf(a, slot.key);
      if (rid) seen.set(rid, (seen.get(rid) ?? 0) + 1);
    }
    for (const c of seen.values()) variety += Math.max(0, c - 1) * v.sameDayRepeatPenaltyCents;
  }
  const dinners = ctx.slots.filter((x) => x.mealType === 'dinner');
  const proteinOf = (rid?: string) => rid ? ctx.recipes.get(rid)!.tags.find((t) => t.startsWith('protein:')) : undefined;
  for (let i = 1; i < dinners.length; i++) {
    const r1 = recipeOf(a, dinners[i - 1]!.key), r2 = recipeOf(a, dinners[i]!.key);
    const p1 = proteinOf(r1), p2 = proteinOf(r2);
    if (p1 && p1 === p2) variety += v.consecutiveProteinPenaltyCents;
    if (r1 && r1 === r2) variety += v.backToBackDinnerPenaltyCents;
  }
  for (const dn of dinners) {
    const rid = recipeOf(a, dn.key);
    if (rid && ctx.input.lastWeekDinners?.includes(rid)) variety += v.lastWeekDinnerPenaltyCents;
  }
  // house rules (Settings › House rules). Meals the user kept don't count: "unless you pick it yourself".
  const lockedKeys = ctx.input.locked ?? {};
  const capUses = new Map<string, number>();
  const proteinDishes = new Map<string, Set<string>>();
  let easyNight = false;
  for (const slot of ctx.slots) {
    const o = a.get(slot.key);
    if (o?.type !== 'recipe') continue;
    const r = ctx.recipes.get(o.recipeId)!;
    if (slot.mealType === 'dinner' && slot.capMin !== undefined && r.activeMin <= EASY_NIGHT_MAX_MIN) easyNight = true;
    if (slot.key in lockedKeys) continue;
    for (const id of ctx.capsByRecipe.get(o.recipeId) ?? []) capUses.set(id, (capUses.get(id) ?? 0) + 1);
    if (slot.mealType === 'lunch' || slot.mealType === 'dinner') {
      const pr = proteinOf(o.recipeId);
      if (pr) proteinDishes.set(pr, (proteinDishes.get(pr) ?? new Set()).add(o.recipeId));
    }
  }
  for (const c of ctx.rules.ingredientWeeklyCaps) {
    const n = capUses.get(c.ingredientId) ?? 0;
    const name = ctx.ingredients.get(c.ingredientId)?.name ?? c.ingredientId;
    const max = perPlan(ctx, c.maxMealsPerWeek);
    if (n > max) violations.push({ rule: 'houseRule', message: `${name} would be in ${n} meals (house rule: at most ${max})` });
  }
  const maxDishes = perPlan(ctx, ctx.rules.proteinMaxDishesPerWeek);
  if (maxDishes > 0) {
    for (const [pr, set] of proteinDishes) {
      if (set.size > maxDishes) violations.push({ rule: 'houseRule', message: `${set.size} different ${pr.slice('protein:'.length)} dishes (house rule: at most ${maxDishes})` });
    }
  }
  // checked once every dinner is chosen (dinners are built first, so the greedy build already sees it);
  // only where some weeknight could have an easy dinner at all
  const allDinners = complete || ctx.slots.every((x) => x.mealType !== 'dinner' || a.has(x.key));
  if (allDinners && ctx.rules.easyNightPerWeek && ctx.easyNightPossible && !easyNight) {
    violations.push({ rule: 'houseRule', message: `No weeknight dinner takes ${EASY_NIGHT_MAX_MIN} minutes or less (house rule: one easy night a week)` });
  }

  const favUses = new Map<string, number>();
  for (const slot of ctx.slots) {
    const o = a.get(slot.key);
    if (o?.type === 'recipe' && ctx.favorites.has(o.recipeId)) favUses.set(o.recipeId, (favUses.get(o.recipeId) ?? 0) + 1);
  }
  for (const n of favUses.values()) variety -= Math.min(n, v.favoriteMaxUsesPerWeek) * v.favoriteBonusCents;
  return { cents: variety, violations };
}
