// Planner engine (PLAN §4). Pure and synchronous, so it runs unchanged in the Web Worker (worker.ts).
// Seeded: the same input gives the same plan.
import type {
  Allergen, Cents, Group, HouseRules, ISODate, Ingredient, InventoryLot, LunchMode, MealType, Price, Rating, Recipe,
  RecipeFacts, RecipeIngredient, Settings, Store, Weekday
} from '../data/schema';
import { defaultHouseRules, defaultVariety } from './defaults';
import { drawdownCents, type CostSettings } from '../domain/cost';
import { addDays, daysBetween, weekdayOf } from '../domain/dates';
import { healthPenaltyCents, householdDayScore, personDayScore, produceServingsFor, type PersonDayIntake } from '../domain/health';
import { hazardsForAge, recipeFacts, scaleNutrition } from '../domain/nutrition';
import { cheapestMix, type PackageMix } from '../domain/packages';
import { plannedPeople, servingsFor, withinCalorieBand, type Person } from '../domain/portions';

// ---------------------------------------------------------------- inputs / outputs

/** One-off change to a day's lunches (PLAN §4.7), e.g. daycare closed: the toddler eats lunch at home. */
export type LunchOverride = { group: Group; mode: LunchMode | 'none' }[];

export interface PlannerInput {
  startDate: ISODate;                 // shopping day; the plan runs 7 days from here
  seed: number;
  settings: Settings;
  ingredients: Ingredient[];
  recipes: Recipe[];
  recipeIngredients: RecipeIngredient[];
  inventory: InventoryLot[];
  prices: Price[];
  stores: Store[];
  ratings: Rating[];
  locked?: Record<string, Option>;    // slot key → kept meal ("Keep this")
  lunchOverrides?: Record<ISODate, LunchOverride>;
  lastWeekDinners?: string[];         // recipe ids
  /** Replan from this date (PLAN-15): earlier days are already eaten and aren't planned again. */
  fromDate?: ISODate;
  /** Slots already eaten or decided on the replan day, left out of the new plan. */
  skipSlots?: string[];
  timeBudgetMs?: number;              // default 2000
  now?: () => number;                 // injectable clock for tests
}

export type Option =
  | { type: 'recipe'; recipeId: string }
  | { type: 'leftover'; fromSlot: string }
  /** Food already cooked before a replan (PLAN-15): eaten from the fridge, nothing to buy. */
  | { type: 'cooked'; recipeId: string; madeOn: ISODate; mealId?: string };

export interface SlotDef {
  key: string;            // e.g. "3:dinner", "4:lunch:kids"
  day: number;            // 0 = shopping day
  date: ISODate;
  mealType: MealType;
  group: Group;
  people: Person[];
  daycare: boolean;       // packed, nut-free, toddler-safe, no reheating
  packed?: boolean;       // packed lunch (packable recipes only)
  smoothie?: boolean;     // the daily smoothie (a snack-type slot after breakfast, fixed portion)
  capMin?: number;        // active-time cap
  order: number;          // chronological order within the week
}

export interface Side { ingredientId: string; name: string; qtyBase: number }

export interface PlannedSlot {
  slot: SlotDef;
  option: Option;
  recipeId: string;
  servings: number;                    // servings eaten at this meal (a cooked dinner's leftovers are counted where they're eaten)
  portions: { personId: string; servings: number }[];
  side?: Side;                         // staple side that tops the meal up (fruit, yogurt, milk, bread)
  prepNotes: string[];                 // for young children: "Grapes: quarter lengthwise", spicy food set aside
  explanation: string;
}

export interface ShoppingLine {
  ingredientId: string;
  storeId: string;
  qtyBase: number;
  packages: { priceId: string; qtyBase: number; count: number; priceCents: Cents }[];
  cashCents: Cents;
}

/** A hard rule the plan breaks, in plain words. `rule` groups them for the UI. */
export interface Violation {
  rule: 'noOption' | 'calories' | 'produce' | 'dinnerRepeat' | 'houseRule' | 'leftover' | 'keeps' | 'noPrice';
  message: string;
  slotKey?: string;
}

export interface PersonDay {
  day: number; personId: string;
  kcal: number; kcalRef: number; sodiumMg: number; produceServings: number; score: number;
}

export interface Evaluation {
  score: number;
  cashCents: number;
  trueCostCents: number;
  pantryUsedCents: number;          // drawdown cost (part of true cost)
  pantryValueUsedCents: number;     // full value of owned food used ("used $X of food you had")
  creditCents: number;
  wastePenaltyCents: number;
  healthPenaltyCents: number;
  varietyCents: number;
  dayScores: number[];
  personDays: PersonDay[];
  violations: Violation[];
  warnings: string[];               // soft issues shown to the user, e.g. a pre-shopping top-up
  shopping: ShoppingLine[];
  usedExpiring: Map<string, string[]>; // slot key → owned ingredient names expiring during the plan
  vegSides: Map<string, number>;       // dinner slot key → grams of frozen-veg side added (house rule)
  sides: Map<string, Side>;            // slot key → staple side
  portions: Map<string, Map<string, number>>; // slot key → person → servings eaten (snacks sized to close the day)
}

export interface PlanResult {
  ok: boolean;
  meals: PlannedSlot[];
  evaluation: Evaluation;
  iterations: number;
  elapsedMs: number;
  firstPlanMs: number;                // time to the first complete plan (the part a slow phone can't skip)
}

// ---------------------------------------------------------------- constants

const HARD = 10_000;                 // cents per broken hard rule during search
const PRE_SHOP_TOPUP = 300;          // soft: Saturday breakfast needs something before the morning trip
const DAYS = 7;
const SLOT_RANK: Record<MealType, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
const TODDLER_MILK_ML = 473;         // ~2 cups a day for ages 1–3 (PLAN §4.2)
const VEG_SIDE_G = { adult: 80, young: 40 };  // one fruit/veg serving (PLAN §4.2)
const VEG_SIDE_BELOW = 1;            // a dinner with under 1 produce serving per serving gets a side
const EASY_NIGHT_MAX_MIN = 20;       // "easy night": a weeknight dinner with this little hands-on time
// Daily smoothie: a fixed share of each person's day (the toddler's is small: milk already covers much of the day).
const SMOOTHIE_SHARE = { adult: 0.1, young: 0.06 };
const SNACK_MIN_FACTOR = { normal: 0.5, withSmoothie: 0.25 }; // smallest gap-closing snack, × its usual portion
const SNACK_SKIP_ABOVE = 0.97;       // share of the day's calories after which a person gets no snack
const LEFTOVER_MAX_DAYS = 4;
/**
 * Most servings of one recipe a person eats at a meal. Sizing purely by calories gave 3½ muffins for breakfast and
 * 5 slices of toast (SPIKE open issues); the rest of the meal's calories come from a staple side instead.
 */
const MAX_SERVINGS = { adult: 1.75, young: 1.25 };
const SIDE_MIN_GAP_KCAL = 60;        // smaller gaps are left to the day's snack
/** Staple sides by meal: [ingredient id, most per adult, most per young child] in base units (count, g or ml). */
const SIDES: Record<'breakfast' | 'lunch' | 'dinner', [string, number, number][]> = {
  breakfast: [['banana', 2, 0.5], ['yogurt', 225, 110], ['clementine', 3, 1], ['wholeMilk', 250, 0]],
  lunch: [['apple', 1, 0.5], ['banana', 1, 0.5], ['clementine', 3, 1], ['yogurt', 170, 110]],
  dinner: [['wheatBread', 70, 30], ['banana', 1, 0.5], ['wholeMilk', 250, 0]]
};
const SIDE_ROTATION = 2;             // alternate between the 2 best sides across the week
const GREEDY_TOP = 24;               // greedy build scores only the most promising candidates when there are many
const GREEDY_RANDOM = 6;
const GREEDY_PRUNE_ABOVE = 40;

const DAY_NAME: Record<Weekday, string> = {
  sat: 'Saturday', sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday'
};

export function isYoung(p: Pick<Person, 'kind' | 'ageYears'>): boolean { return p.kind === 'child' && (p.ageYears ?? 99) < 4; }

/** Servings a person would need from this recipe to reach their share of the day. */
function wantedServings(p: Person, slot: SlotDef, kcalPerServing: number): number {
  if (!slot.smoothie) return servingsFor(p, slot.mealType, kcalPerServing);
  return kcalPerServing > 0 ? (p.kcalRef * SMOOTHIE_SHARE[isYoung(p) ? 'young' : 'adult']) / kcalPerServing : 0;
}

/** Servings actually served: capped, except for smoothies (already a small fixed share). */
function slotServings(p: Person, slot: SlotDef, kcalPerServing: number): number {
  const want = wantedServings(p, slot, kcalPerServing);
  return slot.smoothie ? want : Math.min(want, MAX_SERVINGS[isYoung(p) ? 'young' : 'adult']);
}

// ---------------------------------------------------------------- context

interface Ctx {
  input: PlannerInput;
  s: Settings;
  v: Settings['variety'];
  cost: CostSettings;
  planEnd: ISODate;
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

function buildSlots(s: Settings, people: Person[], start: ISODate, overrides: Record<ISODate, LunchOverride>): SlotDef[] {
  const slots: SlotDef[] = [];
  const kids = people.filter((p) => p.kind === 'child');
  const adults = people.filter((p) => p.kind === 'adult');
  for (let day = 0; day < DAYS; day++) {
    const date = addDays(start, day);
    const wd = weekdayOf(date);
    const weekday = wd !== 'sat' && wd !== 'sun';
    const add = (mealType: MealType, group: Group, who: Person[], extra: Partial<SlotDef> = {}) => {
      if (!who.length) return;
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

/** Why a recipe can't go in a slot, or undefined if it can. The first reason found, in plain words. */
function ineligibleReason(ctx: Ctx, r: Recipe, slot: SlotDef, asLeftover: boolean): string | undefined {
  const f = ctx.facts.get(r.id)!;
  const allergies = new Set<Allergen>(ctx.s.allergies);
  if (f.allergens.some((a) => allergies.has(a))) return 'allergy';
  const lines = ctx.lines.get(r.id) ?? [];
  if (lines.some((l) => l.ingredientId && ctx.s.excludedIngredientIds.includes(l.ingredientId))) return 'excluded';
  for (const p of slot.people) {
    if (p.kind === 'child' && hazardsForAge(f, ctx.ingredients, p.ageYears ?? 99).some((h) => h.level === 'avoid')) return 'child';
  }
  if (slot.daycare && !f.verified) return 'unchecked';
  if (slot.daycare && !f.nutFree) return 'nuts';
  if (slot.packed && !r.packable) return 'packable';
  if (!asLeftover && slot.capMin !== undefined && r.activeMin > slot.capMin) return 'time';
  return undefined;
}

function eligible(ctx: Ctx, r: Recipe, slot: SlotDef, asLeftover: boolean): boolean {
  return ineligibleReason(ctx, r, slot, asLeftover) === undefined;
}

function slotName(slot: SlotDef): string {
  const day = DAY_NAME[weekdayOf(slot.date)];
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

function prepare(input: PlannerInput): Ctx {
  const s = input.settings;
  const people = plannedPeople(s);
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
    ...s.kids.map((k): [string, string] => [k.id, `the ${k.ageYears}-year-old`])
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

  const planEnd = addDays(input.startDate, DAYS - 1);
  const skip = new Set(input.skipSlots ?? []);
  const fromDay = input.fromDate ? Math.max(0, daysBetween(input.startDate, input.fromDate)) : 0;
  const slots = buildSlots(s, people, input.startDate, input.lunchOverrides ?? {}).filter((x) => x.day >= fromDay && !skip.has(x.key));
  const partialDays = new Set(input.skipSlots?.map((k) => Number(k.split(':')[0])).filter((d) => d >= fromDay) ?? []);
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
    dates: Array.from({ length: DAYS }, (_, d) => addDays(input.startDate, d)),
    bought: new Map(input.ingredients.map((i) => {
      const expires = addDays(addDays(input.startDate, fromDay), preferredShelf(i));   // bought on the (re)plan's first day
      return [i.id, { expires, daysLeft: daysBetween(planEnd, expires) }];
    })),
    lotDaysLeft: new Map(input.inventory.map((l) => [l.id, daysBetween(planEnd, l.expiresAt)])),
    milkId: input.ingredients.find((i) => i.name === 'whole milk')?.id,
    vegSideId: input.ingredients.find((i) => i.name === 'frozen mixed vegetables')?.id,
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
    const ofType = input.recipes.filter((r) => r.mealTypes.includes(slot.mealType))
      // smoothie slots take only smoothies; with a daily smoothie on, the regular snack is something else
      .filter((r) => slot.smoothie ? isSmoothie(r) : !(s.dailySmoothie && slot.mealType === 'snack' && isSmoothie(r)));
    const opts: Option[] = ofType
      .filter((r) => !disliked.has(r.id) && eligible(ctx, r, slot, false))
      .map((r) => ({ type: 'recipe', recipeId: r.id }));
    // leftovers only where some dinner or lunch could be eaten here as leftovers at all
    const leftoversFit = slot.mealType === 'lunch' && input.recipes.some((r) =>
      !disliked.has(r.id) && (r.mealTypes.includes('dinner') || r.mealTypes.includes('lunch')) && eligible(ctx, r, slot, true));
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

// ---------------------------------------------------------------- evaluation

type Assignment = Map<string, Option>;

/** The slot where a meal is cooked: itself, or (following leftovers of leftovers) the meal they came from. */
function rootSlot(a: Assignment, key: string): string | undefined {
  let k = key;
  for (let i = 0; i < DAYS * 4; i++) {          // sources are always earlier, so chains end
    const o = a.get(k);
    if (!o) return undefined;
    if (o.type !== 'leftover') return k;
    k = o.fromSlot;
  }
  return undefined;
}

function recipeOf(a: Assignment, key: string): string | undefined {
  const root = rootSlot(a, key);
  const o = root ? a.get(root) : undefined;
  return o && o.type !== 'leftover' ? o.recipeId : undefined;
}

interface Demand { ingredientId: string; qty: number; order: number; date: ISODate; slotKey: string; day: number; mealType: MealType }

const emptyIntake = (): PersonDayIntake => ({ kcal: 0, proteinG: 0, carbG: 0, fatG: 0, sodiumMg: 0, addedSugarG: 0, produceGrams: 0, juiceGrams: 0, nova4Kcal: 0 });

export function evaluate(ctx: Ctx, a: Assignment, complete: boolean): Evaluation {
  const violations: Violation[] = [];
  const warnings: string[] = [];
  let topUp = 0;
  const { s, cost, v } = ctx;
  const kcalPer = (rid: string) => Math.max(1, ctx.facts.get(rid)!.perServing.kcal);
  const dayName = (d: number) => DAY_NAME[weekdayOf(ctx.dates[d]!)];

  // 1. portions
  const intake = new Map<string, PersonDayIntake>();       // `${day}|${person}`
  const intakeKey = (d: number, p: string) => `${d}|${p}`;
  const addIntake = (day: number, pid: string, rid: string, servings: number) => {
    const f = ctx.facts.get(rid)!;
    const k = intakeKey(day, pid);
    const cur = intake.get(k) ?? emptyIntake();
    const n = scaleNutrition(f.perServing, servings);
    intake.set(k, {
      kcal: cur.kcal + n.kcal, proteinG: cur.proteinG + n.proteinG, carbG: cur.carbG + n.carbG, fatG: cur.fatG + n.fatG,
      sodiumMg: cur.sodiumMg + n.sodiumMg, addedSugarG: cur.addedSugarG + n.addedSugarG,
      produceGrams: cur.produceGrams + f.produceServingsPerServing * 80 * servings, juiceGrams: 0,
      nova4Kcal: cur.nova4Kcal + f.nova4KcalPerServing * servings
    });
  };
  const addFood = (day: number, pid: string, ing: Ingredient, qtyBase: number) => {
    const n = scaleNutrition(ing.nutrition, ing.baseUnit === 'count' ? qtyBase : qtyBase / 100);
    const grams = ing.baseUnit === 'count' ? qtyBase * (ing.gramsPerCount ?? 0) : qtyBase;
    const k = intakeKey(day, pid);
    const cur = intake.get(k) ?? emptyIntake();
    intake.set(k, {
      ...cur, kcal: cur.kcal + n.kcal, proteinG: cur.proteinG + n.proteinG, carbG: cur.carbG + n.carbG, fatG: cur.fatG + n.fatG,
      sodiumMg: cur.sodiumMg + n.sodiumMg, addedSugarG: cur.addedSugarG + n.addedSugarG,
      produceGrams: cur.produceGrams + (ing.isProduce && !ing.isStarch ? grams : 0),
      nova4Kcal: cur.nova4Kcal + (ing.nova === 4 ? n.kcal : 0)
    });
  };

  // toddler milk (a daily staple, counted in intake and cost)
  const milk = ctx.milkId ? ctx.ingredients.get(ctx.milkId) : undefined;
  const toddlers = ctx.people.filter(isYoung);
  if (milk) for (let d = ctx.fromDay; d < DAYS; d++) for (const t of toddlers) addFood(d, t.id, milk, TODDLER_MILK_ML);

  const cooked = new Map<string, number>(); // recipe slot → servings cooked
  const portions = new Map<string, Map<string, number>>();
  const gaps = new Map<string, Map<string, number>>(); // slot → person → kcal short of their share (portion cap)
  for (const slot of ctx.slots) {
    if (slot.mealType === 'snack' && !slot.smoothie) continue;
    const opt = a.get(slot.key);
    if (!opt) {
      const why = ctx.emptyReason.get(slot.key);
      if (why) violations.push({ rule: 'noOption', message: why, slotKey: slot.key });
      continue;
    }
    const rid = recipeOf(a, slot.key);
    if (!rid) { violations.push({ rule: 'leftover', message: `${slotName(slot)} is leftovers of a meal that isn’t cooked`, slotKey: slot.key }); continue; }
    const per = new Map<string, number>();
    const gap = new Map<string, number>();
    for (const p of slot.people) {
      const want = wantedServings(p, slot, kcalPer(rid));
      const sv = slotServings(p, slot, kcalPer(rid));
      per.set(p.id, sv);
      if (want > sv) gap.set(p.id, (want - sv) * kcalPer(rid));
      addIntake(slot.day, p.id, rid, sv);
    }
    if (gap.size) gaps.set(slot.key, gap);
    portions.set(slot.key, per);
    const total = [...per.values()].reduce((x, y) => x + y, 0);
    const cookKey = rootSlot(a, slot.key)!;
    cooked.set(cookKey, (cooked.get(cookKey) ?? 0) + total);
    const root = a.get(cookKey)!;
    if (opt.type !== 'recipe') {
      const madeDay = root.type === 'cooked' ? daysBetween(ctx.input.startDate, root.madeOn) : ctx.slotByKey.get(cookKey)!.day;
      const r = ctx.recipes.get(rid)!;
      if (slot.day - madeDay > r.leftoverShelfLifeDays) violations.push({ rule: 'leftover', message: `${slotName(slot)}: leftovers of ${r.title} would be too old`, slotKey: slot.key });
      if (!eligible(ctx, r, slot, true)) violations.push({ rule: 'leftover', message: `${slotName(slot)}: ${r.title} isn’t allowed there`, slotKey: slot.key });
    }
  }

  // staple sides top up meals whose portion was capped (PLAN §4.3: staples close the calorie gap)
  const sides = new Map<string, Side>();
  const sideDemand: { key: string; ing: Ingredient; qty: number }[] = [];
  for (const [key, gap] of gaps) {
    const slot = ctx.slotByKey.get(key)!;
    const choices = ctx.sideChoices.get(key) ?? [];
    const ing = choices[slot.day % Math.max(1, choices.length)];
    if (!ing) continue;
    const row = SIDES[slot.mealType as 'breakfast' | 'lunch' | 'dinner'].find(([id]) => id === ing.id)!;
    const kcalPerUnit = ing.baseUnit === 'count' ? ing.nutrition.kcal : ing.nutrition.kcal / 100;
    let qty = 0;
    for (const p of slot.people) {
      const g = gap.get(p.id) ?? 0;
      if (g < SIDE_MIN_GAP_KCAL) continue;
      const max = isYoung(p) ? row[2] : row[1];
      const q = Math.min(max, g / kcalPerUnit);
      if (q <= 0) continue;
      addFood(slot.day, p.id, ing, q);
      qty += q;
    }
    if (qty > 0) {
      sides.set(key, { ingredientId: ing.id, name: ing.name, qtyBase: qty });
      sideDemand.push({ key, ing, qty });
    }
  }

  // house rule: a vegetable with every dinner. Dinners light on vegetables get a frozen-veg side.
  const vegSides = new Map<string, number>(); // dinner slot → grams of side
  const vegSide = ctx.rules.vegWithEveryDinner && ctx.vegSideId ? ctx.ingredients.get(ctx.vegSideId) : undefined;
  if (vegSide) {
    for (const slot of ctx.slots) {
      if (slot.mealType !== 'dinner') continue;
      const rid = recipeOf(a, slot.key);
      if (!rid || ctx.facts.get(rid)!.produceServingsPerServing >= VEG_SIDE_BELOW) continue;
      let grams = 0;
      for (const p of slot.people) {
        const g = isYoung(p) ? VEG_SIDE_G.young : VEG_SIDE_G.adult;
        grams += g;
        addFood(slot.day, p.id, vegSide, g);
      }
      vegSides.set(slot.key, grams);
    }
  }

  // snacks close each person's calorie gap (PLAN §4.3)
  for (const slot of ctx.slots) {
    if (slot.mealType !== 'snack' || slot.smoothie) continue;
    const rid = recipeOf(a, slot.key);
    if (!rid) {
      const why = ctx.emptyReason.get(slot.key);
      if (why && !a.get(slot.key)) violations.push({ rule: 'noOption', message: why, slotKey: slot.key });
      continue;
    }
    const minFactor = s.dailySmoothie ? SNACK_MIN_FACTOR.withSmoothie : SNACK_MIN_FACTOR.normal;
    const per = new Map<string, number>();
    for (const p of slot.people) {
      const have = intake.get(intakeKey(slot.day, p.id))?.kcal ?? 0;
      const normal = servingsFor(p, 'snack', kcalPer(rid));
      // a person whose day is already full skips the snack (the toddler, after daycare lunch and milk)
      const sv = !complete || ctx.partialDays.has(slot.day) ? normal
        : have >= p.kcalRef * SNACK_SKIP_ABOVE ? 0
        : Math.min(3 * normal, Math.max(minFactor * normal, (p.kcalRef - have) / kcalPer(rid)));
      per.set(p.id, sv);
      addIntake(slot.day, p.id, rid, sv);
    }
    cooked.set(slot.key, [...per.values()].reduce((x, y) => x + y, 0));
    portions.set(slot.key, per);
  }

  // 2. ingredient demand, chronological
  const demands: Demand[] = [];
  const push = (key: string, ingredientId: string, qty: number) => {
    const slot = ctx.slotByKey.get(key)!;
    demands.push({ ingredientId, qty, order: slot.order, date: slot.date, slotKey: key, day: slot.day, mealType: slot.mealType });
  };
  for (const [key, servings] of cooked) {
    if (a.get(key)?.type === 'cooked') continue;     // already in the fridge: nothing to buy
    const rid = recipeOf(a, key)!;
    const r = ctx.recipes.get(rid)!;
    for (const l of ctx.lines.get(rid) ?? []) {
      if (!l.ingredientId || l.optional) continue;
      push(key, l.ingredientId, (l.qtyBase * servings) / r.servings);
    }
  }
  for (const x of sideDemand) push(x.key, x.ing.id, x.qty);
  for (const [key, grams] of vegSides) push(key, vegSide!.id, grams);
  if (milk && toddlers.length) {
    for (let d = ctx.fromDay; d < DAYS; d++) {
      demands.push({ ingredientId: milk.id, qty: TODDLER_MILK_ML * toddlers.length, order: d * 10, date: ctx.dates[d]!, slotKey: `${d}:milk`, day: d, mealType: 'breakfast' });
    }
  }
  demands.sort((x, y) => x.order - y.order);

  // 3. simulate owned inventory (oldest expiry first)
  const lots = ctx.input.inventory
    .filter((l) => l.qtyBase > 0 || l.status !== undefined)
    .map((l) => ({ lot: l, left: l.qtyBase, used: 0 }))
    .sort((x, y) => (x.lot.expiresAt < y.lot.expiresAt ? -1 : 1));
  const lotsByIng = new Map<string, typeof lots>();
  for (const x of lots) {
    const arr = lotsByIng.get(x.lot.ingredientId) ?? [];
    arr.push(x);
    lotsByIng.set(x.lot.ingredientId, arr);
  }
  const buy = new Map<string, { qty: number; lastDate: ISODate }>();
  const preShop: string[] = [];     // owned too little of for the breakfast before the shopping trip
  const statusNeeds = new Set<string>();
  const usedExpiring = new Map<string, string[]>();
  for (const dm of demands) {
    const ing = ctx.ingredients.get(dm.ingredientId)!;
    if (ing.trackMode === 'status') {
      const lot = lotsByIng.get(ing.id)?.[0];
      if (!lot || lot.lot.status !== 'have') statusNeeds.add(ing.id);
      continue;
    }
    let need = dm.qty;
    for (const x of lotsByIng.get(ing.id) ?? []) {
      if (need <= 1e-9) break;
      if (x.left <= 1e-9 || x.lot.expiresAt < dm.date) continue;
      const take = Math.min(x.left, need);
      x.left -= take; x.used += take; need -= take;
      if (x.lot.expiresAt <= ctx.planEnd) {
        const arr = usedExpiring.get(dm.slotKey) ?? [];
        if (!arr.includes(ing.name)) arr.push(ing.name);
        usedExpiring.set(dm.slotKey, arr);
      }
    }
    if (need > 1e-9) {
      if (dm.day === 0 && ctx.fromDay === 0 && dm.mealType === 'breakfast' && ctx.s.shoppingTime === 'morning') {
        if (!preShop.includes(ing.name)) preShop.push(ing.name);
        topUp += PRE_SHOP_TOPUP;
      }
      const b = buy.get(ing.id) ?? { qty: 0, lastDate: dm.date };
      b.qty += need;
      if (dm.date > b.lastDate) b.lastDate = dm.date;
      buy.set(ing.id, b);
    }
  }

  if (preShop.length) {
    const list = preShop.length === 1 ? preShop[0]! : `${preShop.slice(0, -1).join(', ')} and ${preShop[preShop.length - 1]}`;
    warnings.push(`${dayName(0)} breakfast needs ${list} before the shopping trip`);
  }

  // 4. owned food: drawdown and waste
  let pantryUsed = 0, pantryValue = 0, waste = 0;
  for (const x of lots) {
    if (x.lot.qtyBase <= 0) continue;
    const value = x.lot.valueCents ?? (ctx.unitPrice.get(x.lot.ingredientId) ?? 0) * x.lot.qtyBase;
    const perUnit = value / x.lot.qtyBase;
    const daysLeft = ctx.lotDaysLeft.get(x.lot.id)!;
    pantryUsed += drawdownCents(perUnit * x.used, daysLeft, cost);
    pantryValue += perUnit * x.used;
    if (x.lot.expiresAt <= ctx.planEnd && x.left > 1e-9) waste += perUnit * x.left * cost.wasteAversion;
  }

  // 5. purchases: cheapest mix per store, second store only if it saves enough
  let credit = 0;
  const perIng: { ingId: string; qty: number; byStore: Map<string, PackageMix> }[] = [];
  const addPurchase = (ingId: string, qty: number, lastDate: ISODate) => {
    const ing = ctx.ingredients.get(ingId)!;
    const { expires, daysLeft } = ctx.bought.get(ingId)!;
    if (lastDate > expires) violations.push({ rule: 'keeps', message: `${ing.name} bought on ${dayName(0)} won’t keep until ${DAY_NAME[weekdayOf(lastDate)]}` });
    const byStore = new Map<string, PackageMix>();
    const q = Math.ceil(qty * 100) / 100; // 0.01 base-unit resolution keeps the cache effective
    for (const [store, opts] of ctx.priceOptions.get(ingId) ?? []) {
      const key = `${ingId}|${store}|${q}|${daysLeft}`;
      let m = ctx.mixCache.get(key);
      if (m === undefined && !ctx.mixCache.has(key)) {
        m = cheapestMix(q, opts, daysLeft, cost);
        if (ctx.mixCache.size > 50_000) ctx.mixCache.clear();
        ctx.mixCache.set(key, m);
      }
      if (m) byStore.set(store, m);
    }
    if (!byStore.size) { violations.push({ rule: 'noPrice', message: `There’s no price for ${ing.name}. Add one in the pantry or shopping list.` }); return; }
    perIng.push({ ingId, qty, byStore });
  };
  for (const [id, b] of buy) addPurchase(id, b.qty, b.lastDate);
  for (const id of statusNeeds) addPurchase(id, 1, ctx.input.startDate);

  const storeIds = ctx.input.stores.map((x) => x.id);
  const pickAt = (store: string | undefined) =>
    perIng.map((p) => {
      const at = store ? p.byStore.get(store) : undefined;
      if (at) return { p, store: store!, mix: at };
      let best: [string, PackageMix] | undefined;
      for (const e of p.byStore) if (!best || e[1].trueCostCents < best[1].trueCostCents) best = e;
      return { p, store: best![0], mix: best![1] };
    });
  const total = (xs: ReturnType<typeof pickAt>) => xs.reduce((t, x) => t + x.mix.trueCostCents, 0);
  let bestSingle = pickAt(storeIds[0]);
  for (const st of storeIds.slice(1)) {
    const c = pickAt(st);
    if (total(c) < total(bestSingle)) bestSingle = c;
  }
  const split = pickAt(undefined);
  const chosen = total(bestSingle) - total(split) >= s.secondStoreMinSavingsCents ? split : bestSingle;

  let cash = 0;
  const shopping: ShoppingLine[] = [];
  for (const { p, store, mix } of chosen) {
    cash += mix.cashCents;
    credit += mix.creditCents;
    const opts = ctx.priceOptions.get(p.ingId)!.get(store)!;
    shopping.push({
      ingredientId: p.ingId, storeId: store, qtyBase: p.qty, cashCents: mix.cashCents,
      packages: mix.counts.map((c) => {
        const o = opts.find((x) => x.id === c.id)!;
        return { priceId: o.id, qtyBase: o.qtyBase, count: c.count, priceCents: o.priceCents };
      })
    });
  }

  // 6. health
  const dayScores: number[] = [];
  const personDays: PersonDay[] = [];
  let healthPen = 0;
  for (let d = 0; d < DAYS; d++) {
    const ppl: { kcalRef: number; score: number }[] = [];
    for (const p of ctx.people) {
      const it = intake.get(intakeKey(d, p.id));
      if (!it) continue;
      const age = p.kind === 'child' ? p.ageYears : undefined;
      const score = personDayScore(it, age).total;
      const produce = produceServingsFor(it, age);
      ppl.push({ kcalRef: p.kcalRef, score });
      personDays.push({ day: d, personId: p.id, kcal: it.kcal, kcalRef: p.kcalRef, sodiumMg: it.sodiumMg, produceServings: produce, score });
      if (complete && !ctx.partialDays.has(d)) {
        const who = ctx.personLabel.get(p.id) ?? p.id;
        if (!withinCalorieBand(it.kcal, p.kcalRef, s.calorieBand)) {
          violations.push({ rule: 'calories', message: `On ${dayName(d)}, ${who} would get ${Math.round(it.kcal)} calories (aim: about ${p.kcalRef})` });
        }
        if (produce < s.produceFloorPerPerson) violations.push({ rule: 'produce', message: `On ${dayName(d)}, ${who} would get under ${s.produceFloorPerPerson} servings of fruit and vegetables` });
      }
    }
    const sc = householdDayScore(ppl);
    dayScores.push(sc);
    if (ppl.length) healthPen += healthPenaltyCents(sc, s.healthWeightCentsPerDay);
  }

  // 7. variety and favorites (PLAN §4.9)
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
  for (let d = 0; d < DAYS; d++) {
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
    if (n > c.maxMealsPerWeek) violations.push({ rule: 'houseRule', message: `${name} would be in ${n} meals (house rule: at most ${c.maxMealsPerWeek})` });
  }
  const maxDishes = ctx.rules.proteinMaxDishesPerWeek;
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

  const trueCost = cash + pantryUsed - credit;
  const score = trueCost + waste + healthPen + variety + topUp + HARD * violations.length;
  return {
    score, cashCents: cash, trueCostCents: trueCost, pantryUsedCents: pantryUsed, pantryValueUsedCents: pantryValue, creditCents: credit,
    wastePenaltyCents: waste, healthPenaltyCents: healthPen, varietyCents: variety, dayScores, personDays, violations,
    warnings: [...new Set(warnings)], shopping, usedExpiring, vegSides, sides, portions
  };
}

// ---------------------------------------------------------------- search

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

const sideText = (x: Side, ing: Ingredient) =>
  ing.baseUnit === 'count' ? `${x.name} on the side` : ing.baseUnit === 'ml' ? `a glass of ${x.name}` : `${x.name} on the side`;

function describe(ctx: Ctx, a: Assignment, e: Evaluation): PlannedSlot[] {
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
    if (o.type === 'leftover') parts.push(`made ${DAY_NAME[weekdayOf(ctx.slotByKey.get(o.fromSlot)!.date)]}`);
    if (o.type === 'cooked') parts.push(`made ${DAY_NAME[weekdayOf(o.madeOn)]}, already in the fridge`);
    const exp = e.usedExpiring.get(slot.key);
    if (exp?.length) parts.push(`uses ${exp.join(', ')} before it goes off`);
    const takers = leftoverTakers.get(slot.key);
    if (takers?.length) parts.push(`makes ${takers.length} more lunch${takers.length > 1 ? 'es' : ''}`);
    parts.push(o.type !== 'recipe' ? (slot.packed ? 'pack it' : 'reheat') : `${r.activeMin} min`);
    const side = e.sides.get(slot.key);
    if (side) parts.push(`with ${sideText(side, ctx.ingredients.get(side.ingredientId)!)}`);
    if (e.vegSides.has(slot.key)) parts.push('with a frozen-veg side');
    if (slot.daycare) parts.push('nut-free');

    const prepNotes: string[] = [];
    for (const kid of slot.people.filter(isYoung)) {
      for (const h of hazardsForAge(f, ctx.ingredients, kid.ageYears ?? 99)) {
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
      ...(side ? { side } : {})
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

export { prepare as _prepareForTests };
