// The prepared week: constants, who eats which meal, eligible recipes for each slot, and lookups the scoring uses.
import type {
  Allergen, Group, HouseRules, ISODate, Ingredient, MealType, Price, Recipe, RecipeFacts, RecipeIngredient, Settings, SwapGroup, WeekPrefs
} from '../data/schema';
import { swapPools, swapStock } from './swaps';
import { defaultHouseRules, defaultVariety } from './defaults';
import type { CostSettings } from '../domain/cost';
import { addDays, dayName, daysBetween, weekdayOf } from '../domain/dates';
import { hazardsForAge, recipeFacts } from '../domain/nutrition';
import type { PackageMix } from '../domain/packages';
import { isYoung, servingsFor, STAPLE, type Person } from '../domain/portions';
import type { LunchOverride, Option, PlannerInput, SlotDef } from './types';
import { guestNames, mealOff, partOfDayOff, planDays, weekPeople } from './weekPrefs';

export const HARD = 10_000;                 // cents per broken hard rule during search
export const UNSAFE = 100_000;              // a leftover that isn't safe where it's eaten: worse than breaking any other rule
export const PRE_SHOP_TOPUP = 300;          // soft: Saturday breakfast needs something before the morning trip
export const MID_PLAN_TOPUP = 150;          // soft: a plan over a week needs this fresh food bought again partway through
/** Longest plan, in days. A plan's own length is `Ctx.days` (a week unless the walkthrough said otherwise). */
export const DAYS = 14;
const SLOT_RANK: Record<MealType, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
export const VEG_SIDE_G = { adult: 80, young: 40 };  // one fruit/veg serving (PLAN §4.2)
export const VEG_SIDE_BELOW = 1;            // a dinner with under 1 produce serving per serving gets a side
export const EASY_NIGHT_MAX_MIN = 20;       // "easy night": a weeknight dinner with this little hands-on time
// Daily smoothie: a fixed share of each person's day (the toddler's is small: milk already covers much of the day).
const SMOOTHIE_SHARE = { adult: 0.1, young: 0.06 };
export const SNACK_MIN_FACTOR = { normal: 0.5, withSmoothie: 0.25 }; // smallest gap-closing snack, × its usual portion
export const SNACK_SKIP_ABOVE = 0.97;       // share of the day's calories after which a person gets no snack
const LEFTOVER_MAX_DAYS = 4;
/**
 * Most servings of one recipe a person eats at a meal. Sizing purely by calories gave 3½ muffins for breakfast and
 * 5 slices of toast (SPIKE open issues); the rest of the meal's calories come from a staple side instead.
 */
const MAX_SERVINGS = { adult: 1.75, young: 1.25 };
export const SIDE_MIN_GAP_KCAL = 60;        // smaller gaps are left to the day's snack
/** Staple sides by meal: [ingredient id, most per adult, most per young child] in base units (count, g or ml). */
export const SIDES: Record<'breakfast' | 'lunch' | 'dinner', [string, number, number][]> = {
  breakfast: [['banana', 2, 0.5], ['yogurt', 225, 110], ['clementine', 3, 1], ['wholeMilk', 250, 0]],
  lunch: [['apple', 1, 0.5], ['banana', 1, 0.5], ['clementine', 3, 1], ['yogurt', 170, 110]],
  dinner: [['wheatBread', 70, 30], ['banana', 1, 0.5], ['wholeMilk', 250, 0]]
};
const SIDE_ROTATION = 2;             // alternate between the 2 best sides across the week
export const GREEDY_TOP = 24;               // greedy build scores only the most promising candidates when there are many
export const GREEDY_RANDOM = 6;
export const GREEDY_PRUNE_ABOVE = 40;



/**
 * A weekly limit for this plan: the same for a week or less, scaled up for a longer plan (tuna once a week is twice in
 * a 14-day plan; a dinner twice a week is 3 times in 10 days).
 */
export function perPlan(ctx: Pick<Ctx, 'days'>, weekly: number): number {
  return ctx.days <= 7 ? weekly : Math.round((weekly * ctx.days) / 7);
}

/** Servings a person would need from this recipe to reach their share of the day. */
export function wantedServings(p: Person, slot: SlotDef, kcalPerServing: number): number {
  if (!slot.smoothie) return servingsFor(p, slot.mealType, kcalPerServing);
  return kcalPerServing > 0 ? (p.kcalRef * SMOOTHIE_SHARE[isYoung(p) ? 'young' : 'adult']) / kcalPerServing : 0;
}

/** Servings actually served: capped, except for smoothies (already a small fixed share). */
export function slotServings(p: Person, slot: SlotDef, kcalPerServing: number): number {
  const want = wantedServings(p, slot, kcalPerServing);
  return slot.smoothie ? want : Math.min(want, MAX_SERVINGS[isYoung(p) ? 'young' : 'adult']);
}

// ---------------------------------------------------------------- context

export interface Ctx {
  input: PlannerInput;
  s: Settings;
  v: Settings['variety'];
  cost: CostSettings;
  planEnd: ISODate;
  days: number;                                    // days the plan covers (7 unless the walkthrough said fewer)
  people: Person[];
  personLabel: Map<string, string>;
  ingredients: Map<string, Ingredient>;
  recipes: Map<string, Recipe>;
  lines: Map<string, RecipeIngredient[]>;
  facts: Map<string, RecipeFacts>;
  slots: SlotDef[];
  slotByKey: Map<string, SlotDef>;
  candidates: Map<string, Option[]>;
  emptyReason: Map<string, string>;                // slot key → why no recipe fits
  roughCost: Map<string, number>;                  // recipe → cents per kcal, owned food discounted (greedy pruning)
  priceOptions: Map<string, Map<string, { id: string; qtyBase: number; priceCents: number }[]>>; // ing → store → options
  unitPrice: Map<string, number>;   // cheapest cents per base unit (for valuing owned food)
  favorites: Set<string>;
  milkId?: string;
  rules: HouseRules;
  vegSideId?: string;                              // frozen mixed vegetables, for the vegetable side
  sideChoices: Map<string, Ingredient[]>;          // slot key → staple sides that suit everyone there, best first
  swapLines: Map<string, RecipeIngredient[]>;      // recipe → its "or any vegetable/fruit" lines
  swapPools: Record<SwapGroup, Ingredient[]>;      // what those lines may use, cheapest per gram first
  swapStock: Map<string, { grams: number; expires: ISODate }[]>; // owned vegetables and fruit, soonest use-by first
  capsByRecipe: Map<string, string[]>;             // recipe → capped ingredient ids it uses
  mixCache: Map<string, PackageMix | undefined>; // ing|store|qty → cheapest mix (pure, so safe to cache)
  dates: ISODate[];                                // day index → date
  bought: Map<string, { expires: ISODate; daysLeft: number }>; // purchase on shopping day: use-by and life after the plan
  lotDaysLeft: Map<string, number>;
  easyNightPossible: boolean;
  fromDay: number;                                 // first day planned (0 unless replanning)
  partialDays: Set<number>;                        // days with some meals already eaten (no full-day checks)
}

function preferredShelf(ing: Ingredient): number {
  const v = Object.values(ing.shelfLifeDays);
  return v.length ? Math.max(...v) : 180;
}

function buildSlots(s: Settings, people: Person[], start: ISODate, overrides: Record<ISODate, LunchOverride>, week?: WeekPrefs): SlotDef[] {
  const slots: SlotDef[] = [];
  const kids = people.filter((p) => p.kind === 'child');
  const adults = people.filter((p) => p.kind === 'adult');
  for (let day = 0; day < planDays(week); day++) {
    const date = addDays(start, day);
    const wd = weekdayOf(date);
    const weekday = wd !== 'sat' && wd !== 'sun';
    const add = (mealType: MealType, group: Group, who: Person[], extra: Partial<SlotDef> = {}) => {
      if (!who.length || mealOff(week, mealType, date)) return;
      const key = `${day}:${mealType}${group === 'all' ? '' : ':' + group}`;
      slots.push({ key, day, date, mealType, group, people: who, daycare: false, order: day * 10 + SLOT_RANK[mealType], ...extra });
    };
    add('breakfast', 'all', people, weekday ? { capMin: s.caps.weekdayBreakfastMin } : {});
    if (s.dailySmoothie) {
      slots.push({ key: `${day}:smoothie`, day, date, mealType: 'snack', group: 'all', people, daycare: false, smoothie: true, order: day * 10 + 0.5 });
    }
    const sched = overrides[date] ?? s.lunchSchedule[wd] ?? [{ group: 'all', mode: 'home' }];
    for (const g of sched) {
      if (g.mode === 'none') continue;
      const who = g.group === 'all' ? people : g.group === 'adults' ? adults : kids;
      const daycare = g.mode === 'daycare';
      add('lunch', g.group, who, daycare ? { daycare: true, packed: true, capMin: s.caps.daycareLunchMin } : g.mode === 'packed' ? { packed: true } : {});
    }
    add('dinner', 'all', people, weekday ? { capMin: s.caps.weeknightDinnerMin } : {});
    add('snack', 'all', people);
  }
  return slots.sort((a, b) => a.order - b.order);
}

/** Reasons that are about someone's safety (allergies, nuts at daycare, a child's choking hazards), not logistics. */
export const SAFETY_REASONS: ReadonlySet<string> = new Set(['allergy', 'excluded', 'child', 'unchecked', 'nuts']);

/** Why a recipe can't go in a slot, or undefined if it can. The first reason found. */
export function ineligibleReason(ctx: Ctx, r: Recipe, slot: SlotDef, asLeftover: boolean): string | undefined {
  const f = ctx.facts.get(r.id)!;
  const allergies = new Set<Allergen>(ctx.s.allergies);
  if (f.allergens.some((a) => allergies.has(a))) return 'allergy';
  const lines = ctx.lines.get(r.id) ?? [];
  // an excluded vegetable or fruit on an "or any …" line is simply swapped for another one
  if (lines.some((l) => l.ingredientId && ctx.s.excludedIngredientIds.includes(l.ingredientId)
    && !(l.swap && !l.optional && ctx.swapPools[l.swap].length))) return 'excluded';
  for (const p of slot.people) {
    if (p.kind === 'child' && hazardsForAge(f, ctx.ingredients, p.ageYears ?? 99).some((h) => h.level === 'avoid')) return 'child';
  }
  if (slot.daycare && !f.verified) return 'unchecked';
  if (slot.daycare && !f.nutFree) return 'nuts';
  if (slot.packed && !r.packable) return 'packable';
  if (!asLeftover && slot.capMin !== undefined && r.activeMin > slot.capMin) return 'time';
  return undefined;
}

export function eligible(ctx: Ctx, r: Recipe, slot: SlotDef, asLeftover: boolean): boolean {
  return ineligibleReason(ctx, r, slot, asLeftover) === undefined;
}

export function slotName(slot: SlotDef): string {
  const day = dayName(slot.date);
  if (slot.smoothie) return `${day}’s smoothie`;
  if (slot.daycare) return `${day}’s daycare lunch`;
  const who = slot.group === 'kids' ? ' for the kids' : slot.group === 'adults' ? ' for the adults' : '';
  return `${day}’s ${slot.mealType}${who}`;
}

/** Plain-language reason a slot has no recipe at all, naming what it needs. */
function emptySlotMessage(ctx: Ctx, slot: SlotDef, recipesOfType: Recipe[], disliked: Set<string>): string {
  const name = slotName(slot);
  if (recipesOfType.length === 0) return `Nothing can be planned for ${name}: there are no ${slot.smoothie ? 'smoothie' : slot.mealType} recipes.`;
  const needs: string[] = [];
  if (slot.packed) needs.push('packable');
  if (slot.daycare) needs.push('nut-free (with every ingredient checked)');
  const young = slot.people.filter((p) => isYoung(p));
  if (young.length) needs.push(`safe for ${young.map((p) => ctx.personLabel.get(p.id)).join(' and ')}`);
  if (ctx.s.allergies.length) needs.push(`free of the household’s allergies`);
  if (slot.capMin !== undefined) needs.push(`ready in ${slot.capMin} minutes of hands-on time`);
  const hidden = recipesOfType.filter((r) => disliked.has(r.id)).length;
  return `Nothing fits ${name}. It needs a recipe that is ${needs.join(', ') || 'allowed'}.`
    + (hidden ? ` ${hidden} more ${hidden === 1 ? 'is' : 'are'} marked “Don’t plan this”.` : '')
    + ' Add or edit a recipe, or change the rule in Settings.';
}

export function prepare(input: PlannerInput): Ctx {
  const s = input.settings;
  const people = weekPeople(s, input.week);
  const ingredients = new Map(input.ingredients.map((i) => [i.id, i]));
  const recipes = new Map(input.recipes.map((r) => [r.id, r]));
  const lines = new Map<string, RecipeIngredient[]>();
  for (const raw of input.recipeIngredients) {
    // a line naming an ingredient that isn't in the catalog counts as unmatched (unchecked for allergens, not priced)
    const l = raw.ingredientId && !ingredients.has(raw.ingredientId) ? { ...raw, ingredientId: null } : raw;
    const arr = lines.get(l.recipeId) ?? [];
    arr.push(l);
    lines.set(l.recipeId, arr);
  }
  const facts = new Map(input.recipes.map((r) => [r.id, recipeFacts(r, lines.get(r.id) ?? [], ingredients)]));
  const disliked = new Set(input.ratings.filter((x) => x.rating === 'dislike').map((x) => x.recipeId));
  const favorites = new Set(input.ratings.filter((x) => x.rating === 'fav').map((x) => x.recipeId));
  const personLabel = new Map<string, string>([
    ...s.adults.map((a, i): [string, string] => [a.id, a.name ?? `Adult ${i + 1}`]),
    ...s.kids.map((k): [string, string] => [k.id, `the ${k.ageYears}-year-old`]),
    ...guestNames(input.week)
  ]);

  // latest price per ingredient + store + package size
  const latest = new Map<string, Price>();
  for (const p of input.prices) {
    const k = `${p.ingredientId}|${p.storeId ?? ''}|${p.packageQtyBase}`;
    const prev = latest.get(k);
    if (!prev || prev.observedAt <= p.observedAt) latest.set(k, p);
  }
  const priceOptions: Ctx['priceOptions'] = new Map();
  const unitPrice = new Map<string, number>();
  const anyStore = input.stores[0]?.id ?? 'store';
  for (const p of latest.values()) {
    const store = p.storeId ?? anyStore;
    const byStore = priceOptions.get(p.ingredientId) ?? new Map();
    const arr = byStore.get(store) ?? [];
    arr.push({ id: p.id, qtyBase: p.packageQtyBase, priceCents: p.priceCents });
    byStore.set(store, arr);
    priceOptions.set(p.ingredientId, byStore);
    const u = p.priceCents / p.packageQtyBase;
    unitPrice.set(p.ingredientId, Math.min(unitPrice.get(p.ingredientId) ?? Infinity, u));
  }

  const days = planDays(input.week);
  const planEnd = addDays(input.startDate, days - 1);
  const skip = new Set(input.skipSlots ?? []);
  const fromDay = input.fromDate ? Math.max(0, daysBetween(input.startDate, input.fromDate)) : 0;
  const slots = buildSlots(s, people, input.startDate, input.lunchOverrides ?? {}, input.week).filter((x) => x.day >= fromDay && !skip.has(x.key));
  const partialDays = new Set(input.skipSlots?.map((k) => Number(k.split(':')[0])).filter((d) => d >= fromDay) ?? []);
  // a meal off or a night out: the planner can't see what's eaten instead, so the day isn't checked as a whole
  for (let d = fromDay; d < days; d++) if (partOfDayOff(input.week, addDays(input.startDate, d))) partialDays.add(d);
  const rules = s.houseRules ?? defaultHouseRules();
  const ctx: Ctx = {
    input, s, v: { ...defaultVariety(), ...s.variety }, people, personLabel, ingredients, recipes, lines, facts, slots,
    priceOptions, unitPrice, favorites, planEnd, rules,
    cost: { carryover: s.pantryCarryoverFactor, keepsDays: s.keepsDaysThreshold, wasteAversion: s.wasteAversion },
    slotByKey: new Map(slots.map((x) => [x.key, x])),
    candidates: new Map(),
    emptyReason: new Map(),
    roughCost: new Map(),
    mixCache: new Map(),
    sideChoices: new Map(),
    swapLines: new Map([...lines].map(([rid, ls]) => [rid, ls.filter((l) => l.swap && !l.optional && l.ingredientId)] as const).filter(([, ls]) => ls.length)),
    swapPools: swapPools(input.ingredients, unitPrice, new Set(s.allergies), new Set(s.excludedIngredientIds)),
    swapStock: swapStock(input.inventory, ingredients),
    dates: Array.from({ length: days }, (_, d) => addDays(input.startDate, d)),
    days,
    bought: new Map(input.ingredients.map((i) => {
      const expires = addDays(addDays(input.startDate, fromDay), preferredShelf(i));   // bought on the (re)plan's first day
      return [i.id, { expires, daysLeft: daysBetween(planEnd, expires) }];
    })),
    lotDaysLeft: new Map(input.inventory.map((l) => [l.id, daysBetween(planEnd, l.expiresAt)])),
    milkId: input.ingredients.find((i) => i.name === STAPLE.milk)?.id,
    vegSideId: input.ingredients.find((i) => i.name === STAPLE.vegSide)?.id,
    capsByRecipe: new Map(),
    easyNightPossible: false,
    fromDay, partialDays
  };
  const capped = new Set(rules.ingredientWeeklyCaps.map((c) => c.ingredientId));
  for (const r of input.recipes) {
    const ids = [...new Set((lines.get(r.id) ?? []).filter((l) => !l.optional && l.ingredientId && capped.has(l.ingredientId)).map((l) => l.ingredientId!))];
    if (ids.length) ctx.capsByRecipe.set(r.id, ids);
  }

  // Rough cost per kcal, for ordering greedy candidates only (the real cost comes from evaluate()).
  const owned = new Set(input.inventory.filter((l) => l.qtyBase > 0 || l.status === 'have').map((l) => l.ingredientId));
  for (const r of input.recipes) {
    let cents = 0;
    for (const l of lines.get(r.id) ?? []) {
      if (!l.ingredientId || l.optional) continue;
      const ing = ingredients.get(l.ingredientId);
      if (!ing || ing.trackMode === 'status') continue;
      cents += (unitPrice.get(ing.id) ?? 0) * l.qtyBase * (owned.has(ing.id) ? 0.3 : 1);
    }
    const kcal = Math.max(1, facts.get(r.id)!.perServing.kcal * Math.max(1, r.servings));
    ctx.roughCost.set(r.id, cents / kcal - (favorites.has(r.id) ? 0.05 : 0));
  }

  // Staple sides that suit everyone at each slot (allergies, exclusions, young children), best value first.
  const allergies = new Set<Allergen>(s.allergies);
  for (const slot of slots) {
    if (slot.mealType === 'snack') continue;
    const opts = SIDES[slot.mealType]
      .map(([id]) => ingredients.get(id))
      .filter((i): i is Ingredient => !!i && unitPrice.has(i.id) && i.nutrition.kcal > 0
        && !i.allergens.some((a) => allergies.has(a)) && !s.excludedIngredientIds.includes(i.id)
        && !(slot.people.some(isYoung) && i.youngChildHazard === 'avoid'))
      .sort((a, b) => sideValue(ctx, a) - sideValue(ctx, b));
    ctx.sideChoices.set(slot.key, opts.slice(0, SIDE_ROTATION));
  }

  const isSmoothie = (r: Recipe) => r.tags.includes('smoothie');
  for (const slot of slots) {
    // deleted starter recipes stay in the input (a locked meal may still name one) but are never picked
    const ofType = input.recipes.filter((r) => !r.deletedAt && r.mealTypes.includes(slot.mealType))
      // smoothie slots take only smoothies; with a daily smoothie on, the regular snack is something else
      .filter((r) => slot.smoothie ? isSmoothie(r) : !(s.dailySmoothie && slot.mealType === 'snack' && isSmoothie(r)));
    const opts: Option[] = ofType
      .filter((r) => !disliked.has(r.id) && eligible(ctx, r, slot, false))
      .map((r) => ({ type: 'recipe', recipeId: r.id }));
    // leftovers only where some dinner or lunch could be eaten here as leftovers at all
    const leftoversFit = slot.mealType === 'lunch' && input.recipes.some((r) =>
      !r.deletedAt && !disliked.has(r.id) && (r.mealTypes.includes('dinner') || r.mealTypes.includes('lunch')) && eligible(ctx, r, slot, true));
    if (leftoversFit) {
      // Leftovers: from an earlier dinner, or from an earlier lunch cooked as a batch (packed lunches, PLAN §4.6 / SPIKE).
      for (const d of slots) {
        if (d.day >= slot.day || slot.day - d.day > LEFTOVER_MAX_DAYS) continue;
        if (d.mealType === 'dinner' || (d.mealType === 'lunch' && slot.packed)) opts.push({ type: 'leftover', fromSlot: d.key });
      }
    }
    ctx.candidates.set(slot.key, opts);
    if (slot.mealType === 'dinner' && slot.capMin !== undefined
      && opts.some((o) => o.type === 'recipe' && ctx.recipes.get(o.recipeId)!.activeMin <= EASY_NIGHT_MAX_MIN)) ctx.easyNightPossible = true;
    if (!opts.length) ctx.emptyReason.set(slot.key, emptySlotMessage(ctx, slot, ofType, disliked));
  }
  return ctx;
}

/** Cents per kcal, with fruit preferred (it also counts toward the produce floor). */
function sideValue(ctx: Ctx, i: Ingredient): number {
  const perUnit = ctx.unitPrice.get(i.id)!;
  const kcalPerUnit = i.baseUnit === 'count' ? i.nutrition.kcal : i.nutrition.kcal / 100;
  return (perUnit / kcalPerUnit) * (i.isProduce ? 0.6 : 1);
}

// ---------------------------------------------------------------- a plan in progress

export type Assignment = Map<string, Option>;

/** The slot where a meal is cooked: itself, or (following leftovers of leftovers) the meal they came from. */
export function rootSlot(a: Assignment, key: string): string | undefined {
  let k = key;
  for (let i = 0; i < DAYS * 4; i++) {          // sources are always earlier, so chains end
    const o = a.get(k);
    if (!o) return undefined;
    if (o.type !== 'leftover') return k;
    k = o.fromSlot;
  }
  return undefined;
}

export function recipeOf(a: Assignment, key: string): string | undefined {
  const root = rootSlot(a, key);
  const o = root ? a.get(root) : undefined;
  return o && o.type !== 'leftover' ? o.recipeId : undefined;
}
