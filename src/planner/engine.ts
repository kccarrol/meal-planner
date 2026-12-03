// Planner engine (PLAN §4.6), first version from the planner spike.
// Pure and synchronous so it can run in a Web Worker unchanged. Seeded, so the same input gives the same plan.
import type {
  Allergen, Cents, Group, HouseRules, ISODate, Ingredient, InventoryLot, MealType, Price, Rating, Recipe,
  RecipeFacts, RecipeIngredient, Settings, Store
} from '../data/schema';
import { defaultHouseRules } from './defaults';
import { drawdownCents, type CostSettings } from '../domain/cost';
import { addDays, daysBetween, weekdayOf } from '../domain/dates';
import { healthPenaltyCents, householdDayScore, personDayScore, produceServingsFor, type PersonDayIntake } from '../domain/health';
import { hazardsForAge, recipeFacts, scaleNutrition } from '../domain/nutrition';
import { cheapestMix, type PackageMix } from '../domain/packages';
import { plannedPeople, servingsFor, withinCalorieBand, type Person } from '../domain/portions';

// ---------------------------------------------------------------- inputs / outputs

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
  lastWeekDinners?: string[];         // recipe ids
  timeBudgetMs?: number;              // default 2000
  now?: () => number;                 // injectable clock for tests
}

export type Option = { type: 'recipe'; recipeId: string } | { type: 'leftover'; fromSlot: string };

export interface SlotDef {
  key: string;            // e.g. "3:dinner", "4:lunch:kids"
  day: number;            // 0 = shopping day
  date: ISODate;
  mealType: MealType;
  group: Group;
  people: Person[];
  daycare: boolean;       // packed, nut-free, toddler-safe, no reheating
  smoothie?: boolean;     // the daily smoothie (a snack-type slot after breakfast, fixed portion)
  capMin?: number;        // active-time cap
  order: number;          // chronological order within the week
}

export interface PlannedSlot {
  slot: SlotDef;
  option: Option;
  recipeId: string;
  servings: number;                    // cooked servings (dinners include leftovers made)
  portions: { personId: string; servings: number }[];
  explanation: string;
}

export interface ShoppingLine {
  ingredientId: string;
  storeId: string;
  qtyBase: number;
  packages: { qtyBase: number; count: number; priceCents: Cents }[];
  cashCents: Cents;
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
  violations: string[];
  warnings: string[];               // soft issues shown to the user, e.g. a pre-shopping top-up
  shopping: ShoppingLine[];
  usedExpiring: Map<string, string[]>; // slot key → owned ingredient names expiring during the plan
  vegSides: Map<string, number>;       // dinner slot key → grams of frozen-veg side added (house rule)
}

export interface PlanResult {
  ok: boolean;
  meals: PlannedSlot[];
  evaluation: Evaluation;
  iterations: number;
  elapsedMs: number;
}

// ---------------------------------------------------------------- context

const HARD = 10_000;                 // cents per broken hard rule during search
const PRE_SHOP_TOPUP = 300;          // soft: Saturday breakfast needs something before the morning trip
const DAYS = 7;
const SLOT_RANK: Record<MealType, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
const TODDLER_MILK_ML = 473;         // ~2 cups a day for ages 1–3 (PLAN §4.2)
const VEG_SIDE_G = { adult: 80, young: 40 };  // one fruit/veg serving (PLAN §4.2)
const VEG_SIDE_BELOW = 1;            // a dinner with under 1 produce serving per serving gets a side
const EASY_NIGHT_MAX_MIN = 20;       // "easy night": a weeknight dinner with this little hands-on time
const EASY_NIGHT_MISSING_CENTS = 100;
// Daily smoothie: a fixed share of each person's day (the toddler's is small: milk already covers much of the day).
const SMOOTHIE_SHARE = { adult: 0.1, young: 0.06 };
const SNACK_MIN_FACTOR = { normal: 0.5, withSmoothie: 0.25 }; // smallest gap-closing snack, × its usual portion

function isYoung(p: Person): boolean { return p.kind === 'child' && (p.ageYears ?? 99) < 4; }

/** Servings for one person at one slot: the smoothie has its own share, other slots use PLAN §4.3. */
function slotServings(p: Person, slot: SlotDef, kcalPerServing: number): number {
  if (!slot.smoothie) return servingsFor(p, slot.mealType, kcalPerServing);
  return kcalPerServing > 0 ? (p.kcalRef * SMOOTHIE_SHARE[isYoung(p) ? 'young' : 'adult']) / kcalPerServing : 0;
}

interface Ctx {
  input: PlannerInput;
  s: Settings;
  cost: CostSettings;
  planEnd: ISODate;
  people: Person[];
  ingredients: Map<string, Ingredient>;
  recipes: Map<string, Recipe>;
  lines: Map<string, RecipeIngredient[]>;
  facts: Map<string, RecipeFacts>;
  slots: SlotDef[];
  slotByKey: Map<string, SlotDef>;
  candidates: Map<string, Option[]>;
  priceOptions: Map<string, Map<string, { id: string; qtyBase: number; priceCents: number }[]>>; // ing → store → options
  unitPrice: Map<string, number>;   // cheapest cents per base unit (for valuing owned food)
  favorites: Set<string>;
  milkId?: string;
  rules: HouseRules;
  vegSideId?: string;                              // frozen mixed vegetables, for the vegetable side
  capsByRecipe: Map<string, string[]>;             // recipe → capped ingredient ids it uses
  mixCache: Map<string, PackageMix | undefined>; // ing|store|qty → cheapest mix (pure, so safe to cache)
  dates: ISODate[];                                // day index → date
  bought: Map<string, { expires: ISODate; daysLeft: number }>; // purchase on shopping day: use-by and life after the plan
  lotDaysLeft: Map<string, number>;
}

function preferredShelf(ing: Ingredient): number {
  const v = Object.values(ing.shelfLifeDays);
  return v.length ? Math.max(...v) : 180;
}

function buildSlots(s: Settings, people: Person[], start: ISODate): SlotDef[] {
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
    const sched = s.lunchSchedule[wd] ?? [{ group: 'all', mode: 'home' }];
    for (const g of sched) {
      const who = g.group === 'all' ? people : g.group === 'adults' ? adults : kids;
      const daycare = g.mode === 'daycare';
      add('lunch', g.group, who, daycare ? { daycare: true, capMin: s.caps.daycareLunchMin } : {});
    }
    add('dinner', 'all', people, weekday ? { capMin: s.caps.weeknightDinnerMin } : {});
    add('snack', 'all', people);
  }
  return slots.sort((a, b) => a.order - b.order);
}

function eligible(ctx: Ctx, r: Recipe, slot: SlotDef, asLeftover: boolean): boolean {
  const f = ctx.facts.get(r.id)!;
  const allergies = new Set<Allergen>(ctx.s.allergies);
  if (f.allergens.some((a) => allergies.has(a))) return false;
  const lines = ctx.lines.get(r.id) ?? [];
  if (lines.some((l) => l.ingredientId && ctx.s.excludedIngredientIds.includes(l.ingredientId))) return false;
  for (const p of slot.people) {
    if (p.kind === 'child' && hazardsForAge(f, ctx.ingredients, p.ageYears ?? 99).some((h) => h.level === 'avoid')) return false;
  }
  if (slot.daycare && !(r.packable && f.nutFree)) return false;
  if (!asLeftover && slot.capMin !== undefined && r.activeMin > slot.capMin) return false;
  return true;
}

function prepare(input: PlannerInput): Ctx {
  const s = input.settings;
  const people = plannedPeople(s);
  const ingredients = new Map(input.ingredients.map((i) => [i.id, i]));
  const recipes = new Map(input.recipes.map((r) => [r.id, r]));
  const lines = new Map<string, RecipeIngredient[]>();
  for (const l of input.recipeIngredients) {
    const arr = lines.get(l.recipeId) ?? [];
    arr.push(l);
    lines.set(l.recipeId, arr);
  }
  const facts = new Map(input.recipes.map((r) => [r.id, recipeFacts(r, lines.get(r.id) ?? [], ingredients)]));
  const disliked = new Set(input.ratings.filter((x) => x.rating === 'dislike').map((x) => x.recipeId));
  const favorites = new Set(input.ratings.filter((x) => x.rating === 'fav').map((x) => x.recipeId));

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
  const slots = buildSlots(s, people, input.startDate);
  const ctx: Ctx = {
    input, s, people, ingredients, recipes, lines, facts, slots, priceOptions, unitPrice, favorites, planEnd,
    cost: { carryover: s.pantryCarryoverFactor, keepsDays: s.keepsDaysThreshold, wasteAversion: s.wasteAversion },
    slotByKey: new Map(slots.map((x) => [x.key, x])),
    candidates: new Map(),
    mixCache: new Map(),
    dates: Array.from({ length: DAYS }, (_, d) => addDays(input.startDate, d)),
    bought: new Map(input.ingredients.map((i) => {
      const expires = addDays(input.startDate, preferredShelf(i));
      return [i.id, { expires, daysLeft: daysBetween(planEnd, expires) }];
    })),
    lotDaysLeft: new Map(input.inventory.map((l) => [l.id, daysBetween(planEnd, l.expiresAt)])),
    milkId: input.ingredients.find((i) => i.name === 'whole milk')?.id,
    rules: s.houseRules ?? defaultHouseRules(),
    vegSideId: input.ingredients.find((i) => i.name === 'frozen mixed vegetables')?.id,
    capsByRecipe: new Map()
  };
  const capped = new Set(ctx.rules.ingredientWeeklyCaps.map((c) => c.ingredientId));
  for (const r of input.recipes) {
    const ids = [...new Set((lines.get(r.id) ?? []).filter((l) => !l.optional && l.ingredientId && capped.has(l.ingredientId)).map((l) => l.ingredientId!))];
    if (ids.length) ctx.capsByRecipe.set(r.id, ids);
  }

  const usable = input.recipes.filter((r) => !disliked.has(r.id));
  const isSmoothie = (r: Recipe) => r.tags.includes('smoothie');
  for (const slot of slots) {
    const opts: Option[] = usable
      .filter((r) => r.mealTypes.includes(slot.mealType) && eligible(ctx, r, slot, false))
      // smoothie slots take only smoothies; with a daily smoothie on, the regular snack is something else
      .filter((r) => slot.smoothie ? isSmoothie(r) : !(s.dailySmoothie && slot.mealType === 'snack' && isSmoothie(r)))
      .map((r) => ({ type: 'recipe', recipeId: r.id }));
    if (slot.mealType === 'lunch') {
      for (const d of slots) {
        if (d.mealType !== 'dinner' || d.day >= slot.day) continue;
        const maxDays = 4;
        if (slot.day - d.day > maxDays) continue;
        opts.push({ type: 'leftover', fromSlot: d.key });
      }
    }
    ctx.candidates.set(slot.key, opts);
  }
  return ctx;
}

// ---------------------------------------------------------------- evaluation

type Assignment = Map<string, Option>;

function recipeOf(a: Assignment, key: string): string | undefined {
  const o = a.get(key);
  if (!o) return undefined;
  if (o.type === 'recipe') return o.recipeId;
  const src = a.get(o.fromSlot);
  return src?.type === 'recipe' ? src.recipeId : undefined;
}

interface Demand { ingredientId: string; qty: number; order: number; date: ISODate; slotKey: string; day: number; mealType: MealType }

export function evaluate(ctx: Ctx, a: Assignment, complete: boolean): Evaluation {
  const violations: string[] = [];
  const warnings: string[] = [];
  let topUp = 0;
  const { s, cost } = ctx;
  const kcalPer = (rid: string) => Math.max(1, ctx.facts.get(rid)!.perServing.kcal);

  // 1. portions
  const portions = new Map<string, Map<string, number>>(); // slot → person → servings
  const intake = new Map<string, PersonDayIntake>();       // `${day}|${person}`
  const intakeKey = (d: number, p: string) => `${d}|${p}`;
  const addIntake = (day: number, pid: string, rid: string, servings: number) => {
    const f = ctx.facts.get(rid)!;
    const k = intakeKey(day, pid);
    const cur = intake.get(k) ?? { kcal: 0, proteinG: 0, carbG: 0, fatG: 0, sodiumMg: 0, addedSugarG: 0, produceGrams: 0, juiceGrams: 0, nova4Kcal: 0 };
    const n = scaleNutrition(f.perServing, servings);
    intake.set(k, {
      kcal: cur.kcal + n.kcal, proteinG: cur.proteinG + n.proteinG, carbG: cur.carbG + n.carbG, fatG: cur.fatG + n.fatG,
      sodiumMg: cur.sodiumMg + n.sodiumMg, addedSugarG: cur.addedSugarG + n.addedSugarG,
      produceGrams: cur.produceGrams + f.produceServingsPerServing * 80 * servings, juiceGrams: 0,
      nova4Kcal: cur.nova4Kcal + f.nova4KcalPerServing * servings
    });
  };

  // toddler milk (a daily staple, counted in intake and cost)
  const milk = ctx.milkId ? ctx.ingredients.get(ctx.milkId) : undefined;
  const toddlers = ctx.people.filter((p) => p.kind === 'child' && (p.ageYears ?? 99) < 4);
  if (milk) {
    for (let d = 0; d < DAYS; d++) for (const t of toddlers) {
      const n = scaleNutrition(milk.nutrition, TODDLER_MILK_ML / 100);
      const k = intakeKey(d, t.id);
      const cur = intake.get(k) ?? { kcal: 0, proteinG: 0, carbG: 0, fatG: 0, sodiumMg: 0, addedSugarG: 0, produceGrams: 0, juiceGrams: 0, nova4Kcal: 0 };
      intake.set(k, { ...cur, kcal: cur.kcal + n.kcal, proteinG: cur.proteinG + n.proteinG, carbG: cur.carbG + n.carbG, fatG: cur.fatG + n.fatG, sodiumMg: cur.sodiumMg + n.sodiumMg });
    }
  }

  const cooked = new Map<string, number>(); // recipe slot → servings cooked
  for (const slot of ctx.slots) {
    if (slot.mealType === 'snack' && !slot.smoothie) continue;
    const rid = recipeOf(a, slot.key);
    const opt = a.get(slot.key);
    if (!opt) continue;
    if (!rid) { violations.push(`${slot.key}: leftover of a meal that isn't cooked`); continue; }
    const per = new Map<string, number>();
    for (const p of slot.people) {
      const sv = slotServings(p, slot, kcalPer(rid));
      per.set(p.id, sv);
      addIntake(slot.day, p.id, rid, sv);
    }
    portions.set(slot.key, per);
    const total = [...per.values()].reduce((x, y) => x + y, 0);
    const cookKey = opt.type === 'recipe' ? slot.key : opt.fromSlot;
    cooked.set(cookKey, (cooked.get(cookKey) ?? 0) + total);
    if (opt.type === 'leftover') {
      const src = ctx.slotByKey.get(opt.fromSlot)!;
      const r = ctx.recipes.get(rid)!;
      if (slot.day - src.day > r.leftoverShelfLifeDays) violations.push(`${slot.key}: leftovers too old`);
      if (!eligible(ctx, r, slot, true)) violations.push(`${slot.key}: leftover not allowed here`);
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
        const g = p.kind === 'child' && (p.ageYears ?? 99) < 4 ? VEG_SIDE_G.young : VEG_SIDE_G.adult;
        grams += g;
        const n = scaleNutrition(vegSide.nutrition, g / 100);
        const k = intakeKey(slot.day, p.id);
        const cur = intake.get(k) ?? { kcal: 0, proteinG: 0, carbG: 0, fatG: 0, sodiumMg: 0, addedSugarG: 0, produceGrams: 0, juiceGrams: 0, nova4Kcal: 0 };
        intake.set(k, {
          ...cur, kcal: cur.kcal + n.kcal, proteinG: cur.proteinG + n.proteinG, carbG: cur.carbG + n.carbG, fatG: cur.fatG + n.fatG,
          sodiumMg: cur.sodiumMg + n.sodiumMg, addedSugarG: cur.addedSugarG + n.addedSugarG, produceGrams: cur.produceGrams + g
        });
      }
      vegSides.set(slot.key, grams);
    }
  }

  // snacks close each person's calorie gap (PLAN §4.3)
  for (const slot of ctx.slots) {
    if (slot.mealType !== 'snack' || slot.smoothie) continue;
    const rid = recipeOf(a, slot.key);
    if (!rid) continue;
    const minFactor = s.dailySmoothie ? SNACK_MIN_FACTOR.withSmoothie : SNACK_MIN_FACTOR.normal;
    const per = new Map<string, number>();
    for (const p of slot.people) {
      const have = intake.get(intakeKey(slot.day, p.id))?.kcal ?? 0;
      const normal = servingsFor(p, 'snack', kcalPer(rid));
      const sv = complete ? Math.min(3 * normal, Math.max(minFactor * normal, (p.kcalRef - have) / kcalPer(rid))) : normal;
      per.set(p.id, sv);
      addIntake(slot.day, p.id, rid, sv);
    }
    portions.set(slot.key, per);
    cooked.set(slot.key, [...per.values()].reduce((x, y) => x + y, 0));
  }

  // 2. ingredient demand, chronological
  const demands: Demand[] = [];
  for (const [key, servings] of cooked) {
    const slot = ctx.slotByKey.get(key)!;
    const rid = recipeOf(a, key)!;
    const r = ctx.recipes.get(rid)!;
    for (const l of ctx.lines.get(rid) ?? []) {
      if (!l.ingredientId || l.optional) continue;
      demands.push({ ingredientId: l.ingredientId, qty: (l.qtyBase * servings) / r.servings, order: slot.order, date: slot.date, slotKey: key, day: slot.day, mealType: slot.mealType });
    }
  }
  for (const [key, grams] of vegSides) {
    const slot = ctx.slotByKey.get(key)!;
    demands.push({ ingredientId: vegSide!.id, qty: grams, order: slot.order, date: slot.date, slotKey: key, day: slot.day, mealType: slot.mealType });
  }
  if (milk && toddlers.length) {
    for (let d = 0; d < DAYS; d++) {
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
      if (dm.day === 0 && dm.mealType === 'breakfast' && ctx.s.shoppingTime === 'morning') {
        warnings.push(`Saturday breakfast needs ${ing.name} before the shopping trip`);
        topUp += PRE_SHOP_TOPUP;
      }
      const b = buy.get(ing.id) ?? { qty: 0, lastDate: dm.date };
      b.qty += need;
      if (dm.date > b.lastDate) b.lastDate = dm.date;
      buy.set(ing.id, b);
    }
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
    if (lastDate > expires) violations.push(`${ing.name} bought Saturday won't keep until ${weekdayOf(lastDate)}`);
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
    if (!byStore.size) { violations.push(`no price for ${ing.name}`); return; }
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
        return { qtyBase: o.qtyBase, count: c.count, priceCents: o.priceCents };
      })
    });
  }

  // 6. health
  const dayScores: number[] = [];
  let healthPen = 0;
  for (let d = 0; d < DAYS; d++) {
    const ppl: { kcalRef: number; score: number }[] = [];
    for (const p of ctx.people) {
      const it = intake.get(intakeKey(d, p.id));
      if (!it) continue;
      ppl.push({ kcalRef: p.kcalRef, score: personDayScore(it, p.kind === 'child' ? p.ageYears : undefined).total });
      if (complete) {
        if (!withinCalorieBand(it.kcal, p.kcalRef, s.calorieBand)) violations.push(`day ${d}: ${p.id} gets ${Math.round(it.kcal)} kcal`);
        if (produceServingsFor(it, p.kind === 'child' ? p.ageYears : undefined) < s.produceFloorPerPerson) violations.push(`day ${d}: ${p.id} under the fruit/veg floor`);
      }
    }
    const sc = householdDayScore(ppl);
    dayScores.push(sc);
    if (ppl.length) healthPen += healthPenaltyCents(sc, s.healthWeightCentsPerDay);
  }

  // 7. variety and favorites (PLAN §4.9)
  const v = s.variety;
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
    if (n > v.dinnerMaxPerWeek) violations.push(`${rid} planned for dinner ${n} times (limit ${v.dinnerMaxPerWeek})`);
  }
  for (const n of count((x) => x.mealType === 'breakfast').values()) variety += Math.max(0, n - v.breakfastMaxPerWeek) * v.extraRepeatPenaltyCents.breakfast;
  for (const n of count((x) => x.daycare).values()) variety += Math.max(0, n - v.daycareLunchMaxPerWeek) * v.extraRepeatPenaltyCents.daycareLunch;
  for (const n of count((x) => x.mealType === 'snack').values()) variety += Math.max(0, n - v.snackMaxPerWeek) * v.snackRepeatPenaltyCents;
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
    const p1 = proteinOf(recipeOf(a, dinners[i - 1]!.key)), p2 = proteinOf(recipeOf(a, dinners[i]!.key));
    if (p1 && p1 === p2) variety += v.consecutiveProteinPenaltyCents;
    const r1 = recipeOf(a, dinners[i - 1]!.key), r2 = recipeOf(a, dinners[i]!.key);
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
    if (n > c.maxMealsPerWeek) violations.push(`${ctx.ingredients.get(c.ingredientId)?.name ?? c.ingredientId} in ${n} meals (house rule: ${c.maxMealsPerWeek})`);
  }
  const maxDishes = ctx.rules.proteinMaxDishesPerWeek;
  if (maxDishes > 0) {
    for (const [pr, set] of proteinDishes) {
      if (set.size > maxDishes) violations.push(`${set.size} ${pr.slice('protein:'.length)} dishes (house rule: ${maxDishes})`);
    }
  }
  if (complete && ctx.rules.easyNightPerWeek && !easyNight) variety += EASY_NIGHT_MISSING_CENTS;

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
    wastePenaltyCents: waste, healthPenaltyCents: healthPen, varietyCents: variety, dayScores, violations,
    warnings: [...new Set(warnings)], shopping, usedExpiring, vegSides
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

export function plan(input: PlannerInput): PlanResult {
  const now = input.now ?? (() => performance.now());
  const t0 = now();
  const budget = input.timeBudgetMs ?? 2000;
  const ctx = prepare(input);
  const rand = rng(input.seed);
  const locked = input.locked ?? {};

  let iterations = 0;
  const free = ctx.slots.filter((x) => !(x.key in locked) && (ctx.candidates.get(x.key)?.length ?? 0) > 1);
  const timeLeft = () => now() - t0 < budget;
  let best: Assignment | undefined, bestEval: Evaluation | undefined;

  // Restarts until the time budget runs out: greedy build, random local search, then a full sweep.
  // The first restart always completes, so a plan exists even with a tiny budget.
  for (let restart = 0; restart === 0 || timeLeft(); restart++) {
    // Greedy build (PLAN §4.6 step 3): dinners first, then lunches (leftovers first), breakfasts, snacks.
    const a: Assignment = new Map(Object.entries(locked));
    for (const mt of BUILD_ORDER) {
      for (const slot of ctx.slots.filter((x) => x.mealType === mt && !a.has(x.key))) {
        // First restart: pure greedy. Later restarts: random pick among the 3 best (GRASP), so they explore other plans.
        const scored: [Option, number][] = [];
        for (const c of shuffle(ctx.candidates.get(slot.key)!, rand)) {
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
    while (improved && (restart === 0 || timeLeft())) {
      improved = false;
      for (const slot of free) {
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
  return { ok: bestEval!.violations.length === 0, meals, evaluation: bestEval!, iterations, elapsedMs: now() - t0 };
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function describe(ctx: Ctx, a: Assignment, e: Evaluation): PlannedSlot[] {
  const out: PlannedSlot[] = [];
  const leftoverTakers = new Map<string, string[]>();
  for (const [k, o] of a) if (o.type === 'leftover') leftoverTakers.set(o.fromSlot, [...(leftoverTakers.get(o.fromSlot) ?? []), k]);
  for (const slot of ctx.slots) {
    const o = a.get(slot.key);
    const rid = recipeOf(a, slot.key);
    if (!o || !rid) continue;
    const r = ctx.recipes.get(rid)!;
    const f = ctx.facts.get(rid)!;
    const portions = slot.people.map((p) => ({ personId: p.id, servings: slotServings(p, slot, Math.max(1, f.perServing.kcal)) }));
    const own = portions.reduce((x, y) => x + y.servings, 0);
    const parts: string[] = [];
    if (o.type === 'leftover') parts.push(`leftovers from ${ctx.slotByKey.get(o.fromSlot)!.date.slice(5)}`);
    const exp = e.usedExpiring.get(slot.key);
    if (exp?.length) parts.push(`uses ${exp.join(', ')} before it goes off`);
    const takers = leftoverTakers.get(slot.key);
    if (takers?.length) parts.push(`makes ${takers.length} leftover lunch${takers.length > 1 ? 'es' : ''}`);
    parts.push(o.type === 'leftover' ? 'reheat' : `${r.activeMin} min`);
    if (e.vegSides.has(slot.key)) parts.push('with a frozen-veg side');
    if (slot.daycare) parts.push('nut-free');
    out.push({ slot, option: o, recipeId: rid, servings: own, portions, explanation: parts.join(' · ') });
  }
  return out;
}

export { prepare as _prepareForTests };
