// The planner: fills a week's meals with recipes, keeping the cash spent at the till low. It favors recipes that
// use what's in the pantry (above all what's about to go off), share ingredients with the rest of the week, and
// keeps some variety.
import { addPart, costOf, findStock, makePrices, recipeParts, remaining, stockOf, type Need, type Part, type Prices, type Stock } from './kitchen';
import { normalizeName } from './ingredients';
import { todayISO } from './dates';
import { MEALS, type Meal, type PantryItem, type PlanSlot, type Recipe, type Settings } from './types';

/** The most times one recipe is planned for a meal in a week, before the planner looks elsewhere. */
export const REPEAT_LIMIT: Record<Meal, number> = { breakfast: 5, lunch: 3, dinner: 2, snack: 7 };
/** The most times one recipe is planned in a week across lunches and dinners. */
export const TOTAL_LIMIT = 3;
/** What an ingredient with no known price is assumed to cost, so the planner still prefers what you have. */
export const UNPRICED_CENTS = 150;
/** Food this many days from its use-by date counts as "use soon". */
export const SOON_DAYS = 4;

/** Dinners first: they cost the most, so they get first pick of the pantry. */
const FILL_ORDER: Meal[] = ['dinner', 'lunch', 'breakfast', 'snack'];

/** Weights, in dollars: what the planner would pay for each. */
const W = { have: 0.5, expiring: 3, favorite: 2, perUse: -1.5, nearby: -3, jitter: 1.5 };

export interface PlanContext {
  recipes: Map<string, Recipe>;
  parts: Map<string, Part[]>;
  stock: Map<string, Stock>;
  prices: Prices;
  settings: Settings;
  /** The plan's first day. */
  start: string;
}

export function makeContext(recipes: Recipe[], pantry: PantryItem[], settings: Settings, prices: Prices = makePrices([]), start = todayISO()): PlanContext {
  return {
    recipes: new Map(recipes.map((r) => [r.id, r])),
    parts: new Map(recipes.map((r) => [r.id, recipeParts(r.ingredients)])),
    stock: stockOf(pantry),
    prices, settings, start
  };
}

export const scaleOf = (recipe: Recipe, settings: Settings) => settings.people / (recipe.servings || 1);

/** Can this recipe be planned for this meal? (It's for that meal and has nothing on the avoid list.) */
export function allowed(recipe: Recipe, meal: Meal, settings: Settings): boolean {
  if (!recipe.meals.includes(meal)) return false;
  const avoid = settings.avoid.map(normalizeName).filter(Boolean);
  if (!avoid.length) return true;
  const text = ` ${recipe.ingredients.map((l) => normalizeName(l)).join(' ')} ${normalizeName(recipe.title)} `;
  return !avoid.some((a) => text.includes(` ${a} `));
}

/** The meals still to shop for: everything planned and not yet cooked, with how much each is scaled. */
export function planUses(slots: PlanSlot[], ctx: Pick<PlanContext, 'recipes' | 'settings'>) {
  const times = new Map<string, number>();
  for (const s of slots) if (s.recipeId && !s.cooked && ctx.recipes.has(s.recipeId)) times.set(s.recipeId, (times.get(s.recipeId) ?? 0) + 1);
  return [...times].map(([id, n]) => {
    const r = ctx.recipes.get(id)!;
    return { title: r.title, ingredients: r.ingredients, scale: n * scaleOf(r, ctx.settings) };
  });
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export interface Candidate {
  recipe: Recipe;
  score: number;
  /** Extra cash at the till this recipe adds to the week. */
  cents: number;
  have: number;
  /** Pantry items it uses before they go off. */
  expiring: string[];
}

/** Every allowed recipe for one slot, best first, given everything else already in the plan. */
export function rankCandidates(slot: Pick<PlanSlot, 'day' | 'meal'>, others: PlanSlot[], ctx: PlanContext, rand: () => number = () => 0.5): Candidate[] {
  const usesHere = new Map<string, number>();  // this meal (for the repeat limit)
  const uses = new Map<string, number>();      // any meal
  const nearby = new Set<string>();            // the same day, the day before or the day after
  const needs = new Map<string, Need>();
  for (const s of others) {
    if (!s.recipeId || (s.day === slot.day && s.meal === slot.meal)) continue;
    const r = ctx.recipes.get(s.recipeId);
    if (!r) continue;
    uses.set(s.recipeId, (uses.get(s.recipeId) ?? 0) + 1);
    if (s.meal === slot.meal) usesHere.set(s.recipeId, (usesHere.get(s.recipeId) ?? 0) + 1);
    if (Math.abs(s.day - slot.day) <= 1) nearby.add(s.recipeId);
    if (s.cooked) continue; // already cooked: nothing more to buy for it
    for (const p of ctx.parts.get(s.recipeId) ?? []) needs.set(p.key, addPart(needs.get(p.key), p, scaleOf(r, ctx.settings)));
  }
  const costCache = new Map<Need, number>();
  const cost = (n: Need) => {
    let c = costCache.get(n);
    if (c === undefined) {
      const left = remaining(n, findStock(n, ctx.stock));
      c = costOf(n, left, ctx.prices).cents ?? UNPRICED_CENTS;
      costCache.set(n, c);
    }
    return c;
  };

  const all: (Candidate & { overLimit: boolean })[] = [];
  for (const recipe of ctx.recipes.values()) {
    if (!allowed(recipe, slot.meal, ctx.settings)) continue;
    const mine = new Map<string, Need>();
    for (const p of ctx.parts.get(recipe.id) ?? []) mine.set(p.key, addPart(mine.get(p.key) ?? needs.get(p.key), p, scaleOf(recipe, ctx.settings)));
    let cents = 0, have = 0;
    const expiring: string[] = [];
    for (const [key, n] of mine) {
      const before = needs.get(key);
      cents += cost(n) - (before ? cost(before) : 0);
      const s = findStock(n, ctx.stock);
      if (!s) continue;
      have++;
      if (s.expires) {
        const left = daysBetween(ctx.start, s.expires);
        if (left <= SOON_DAYS && slot.day <= left) expiring.push(s.names[0]!);
      }
    }
    const score = -cents / 100 + W.have * have + W.expiring * expiring.length + (recipe.favorite ? W.favorite : 0)
      + W.perUse * (uses.get(recipe.id) ?? 0) + (nearby.has(recipe.id) ? W.nearby : 0) + W.jitter * rand();
    all.push({
      recipe, score, cents, have, expiring,
      overLimit: (usesHere.get(recipe.id) ?? 0) >= REPEAT_LIMIT[slot.meal]
        || ((slot.meal === 'lunch' || slot.meal === 'dinner') && (uses.get(recipe.id) ?? 0) >= TOTAL_LIMIT)
    });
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
 * Plans `days` days of the meals in settings. Slots in `keep` that are kept or cooked stay as they are; everything
 * else is filled again. Pass a different seed to get a different (but still sensible) plan.
 */
export function buildPlan(ctx: PlanContext, days: number, keep: PlanSlot[] = [], seed = Date.now()): PlanSlot[] {
  const rand = rng(seed);
  const meals = MEALS.filter((m) => ctx.settings.meals.includes(m));
  const kept = new Map(keep.filter((s) => (s.kept || s.cooked) && s.day < days).map((s) => [`${s.day}:${s.meal}`, s]));
  const slots: PlanSlot[] = [];
  for (let day = 0; day < days; day++) {
    for (const meal of meals) slots.push(kept.get(`${day}:${meal}`) ?? { day, meal, recipeId: null, kept: false });
  }
  for (const meal of FILL_ORDER) {
    for (const slot of slots) {
      if (slot.meal !== meal || slot.kept || slot.cooked) continue;
      slot.recipeId = rankCandidates(slot, slots, ctx, rand)[0]?.recipe.id ?? null;
    }
  }
  return slots;
}

export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** One line about a choice: "Uses spinach before it goes off · about $4.20 more to buy". */
export function explain(c: Pick<Candidate, 'have' | 'cents' | 'expiring'>): string {
  const parts = [];
  if (c.expiring.length) parts.push(`Uses ${c.expiring.slice(0, 2).join(' & ')} before ${c.expiring.length > 1 ? 'they go' : 'it goes'} off`);
  else if (c.have) parts.push(`Uses ${c.have} thing${c.have === 1 ? '' : 's'} you have`);
  parts.push(c.cents <= 0 ? 'Nothing more to buy' : `about ${dollars(c.cents)} more to buy`);
  return parts.join(' · ');
}
