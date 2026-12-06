// The planner: fills a week's meals with recipes, favoring the ones that use what's in the pantry and share
// ingredients with the rest of the week (a shorter, cheaper shopping list), with some variety.
import { inPantry, normalizeName, pantryIndex, recipeNeeds, type PantryIndex } from './ingredients';
import { MEALS, type Meal, type PlanSlot, type Recipe, type Settings } from './types';

/** The most times one recipe is planned for a meal in a week, before the planner looks elsewhere. */
export const REPEAT_LIMIT: Record<Meal, number> = { breakfast: 5, lunch: 3, dinner: 2, snack: 7 };
/** The most times one recipe is planned in a week across all meals (breakfasts and snacks may repeat more). */
export const TOTAL_LIMIT = 3;

/** Dinners first: they cost the most, so they get first pick of the pantry. */
const FILL_ORDER: Meal[] = ['dinner', 'lunch', 'breakfast', 'snack'];

const W = { have: 3, shared: 2, toBuy: -1.5, favorite: 4, perUse: -3, nearby: -6, jitter: 2 };

export interface PlanContext {
  recipes: Map<string, Recipe>;
  needs: Map<string, string[]>;
  pantry: PantryIndex;
  settings: Settings;
}

export function makeContext(recipes: Recipe[], pantryNames: string[], settings: Settings): PlanContext {
  return {
    recipes: new Map(recipes.map((r) => [r.id, r])),
    needs: new Map(recipes.map((r) => [r.id, recipeNeeds(r.ingredients)])),
    pantry: pantryIndex(pantryNames),
    settings
  };
}

/** Can this recipe be planned for this meal? (It's for that meal and has nothing on the avoid list.) */
export function allowed(recipe: Recipe, meal: Meal, settings: Settings): boolean {
  if (!recipe.meals.includes(meal)) return false;
  const avoid = settings.avoid.map(normalizeName).filter(Boolean);
  if (!avoid.length) return true;
  const text = ` ${recipe.ingredients.map((l) => normalizeName(l)).join(' ')} ${normalizeName(recipe.title)} `;
  return !avoid.some((a) => text.includes(` ${a} `));
}

export interface Candidate { recipe: Recipe; score: number; have: number; toBuy: number; }

/** Every allowed recipe for one slot, best first, given everything else already in the plan. */
export function rankCandidates(slot: Pick<PlanSlot, 'day' | 'meal'>, others: PlanSlot[], ctx: PlanContext, rand: () => number = () => 0.5): Candidate[] {
  const usesHere = new Map<string, number>();  // this meal (for the repeat limit)
  const uses = new Map<string, number>();      // any meal
  const nearby = new Set<string>();            // the same day, the day before or the day after
  const elsewhere = new Map<string, Set<string>>(); // ingredient → the planned recipes that need it
  for (const s of others) {
    if (!s.recipeId || (s.day === slot.day && s.meal === slot.meal)) continue;
    uses.set(s.recipeId, (uses.get(s.recipeId) ?? 0) + 1);
    if (s.meal === slot.meal) usesHere.set(s.recipeId, (usesHere.get(s.recipeId) ?? 0) + 1);
    if (Math.abs(s.day - slot.day) <= 1) nearby.add(s.recipeId);
    for (const n of ctx.needs.get(s.recipeId) ?? []) elsewhere.set(n, (elsewhere.get(n) ?? new Set()).add(s.recipeId));
  }
  const all: (Candidate & { overLimit: boolean })[] = [];
  for (const recipe of ctx.recipes.values()) {
    if (!allowed(recipe, slot.meal, ctx.settings)) continue;
    let have = 0, shared = 0, toBuy = 0;
    for (const n of ctx.needs.get(recipe.id) ?? []) {
      if (inPantry(n, ctx.pantry)) have++;
      // Shared with another recipe: one purchase covers both. (A dish never "shares" with itself.)
      else if ([...(elsewhere.get(n) ?? [])].some((id) => id !== recipe.id)) shared++;
      else toBuy++;
    }
    const score = W.have * have + W.shared * shared + W.toBuy * toBuy + (recipe.favorite ? W.favorite : 0)
      + W.perUse * (uses.get(recipe.id) ?? 0) + (nearby.has(recipe.id) ? W.nearby : 0) + W.jitter * rand();
    all.push({ recipe, score, have, toBuy: toBuy + shared, overLimit: (usesHere.get(recipe.id) ?? 0) >= REPEAT_LIMIT[slot.meal]
        || ((slot.meal === 'lunch' || slot.meal === 'dinner') && (uses.get(recipe.id) ?? 0) >= TOTAL_LIMIT) });
  }
  // Over the repeat limit only when there's nothing else.
  const within = all.filter((c) => !c.overLimit);
  return (within.length ? within : all).sort((a, b) => b.score - a.score).map(({ overLimit: _, ...c }) => c);
}

/** A small seeded random generator, so a shuffle can be repeated in tests. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Plans `days` days of the meals in settings. Slots in `keep` (kept: true) stay as they are; everything else is
 * filled again. Pass a different seed to get a different (but still sensible) plan.
 */
export function buildPlan(ctx: PlanContext, days: number, keep: PlanSlot[] = [], seed = Date.now()): PlanSlot[] {
  const rand = rng(seed);
  const meals = MEALS.filter((m) => ctx.settings.meals.includes(m));
  const kept = new Map(keep.filter((s) => s.kept && s.day < days).map((s) => [`${s.day}:${s.meal}`, s]));
  const slots: PlanSlot[] = [];
  for (let day = 0; day < days; day++) {
    for (const meal of meals) slots.push(kept.get(`${day}:${meal}`) ?? { day, meal, recipeId: null, kept: false });
  }
  for (const meal of FILL_ORDER) {
    for (const slot of slots) {
      if (slot.meal !== meal || slot.kept) continue;
      slot.recipeId = rankCandidates(slot, slots, ctx, rand)[0]?.recipe.id ?? null;
    }
  }
  return slots;
}

/** One line about a choice: "Uses 3 things you have · 2 to buy". */
export function explain(c: Pick<Candidate, 'have' | 'toBuy'>): string {
  const parts = [];
  if (c.have) parts.push(`Uses ${c.have} thing${c.have === 1 ? '' : 's'} you have`);
  parts.push(c.toBuy ? `${c.toBuy} to buy` : 'Nothing to buy');
  return parts.join(' · ');
}
