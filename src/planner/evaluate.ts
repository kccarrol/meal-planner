// Scoring a plan (PLAN §4.1–4.5): portions, ingredient demand, the pantry over the week, purchases, health, then
// variety and house rules. A full re-simulation each time, so every change is scored exactly.
import type { ISODate, Ingredient, MealType } from '../data/schema';
import { drawdownCents } from '../domain/cost';
import { dayName, daysBetween } from '../domain/dates';
import { healthPenaltyCents, householdDayScore, personDayScore, produceServingsFor, type PersonDayIntake } from '../domain/health';
import { scaleNutrition } from '../domain/nutrition';
import { cheapestMix, type PackageMix } from '../domain/packages';
import { isYoung, servingsFor, TODDLER_MILK_ML, withinCalorieBand } from '../domain/portions';
import type { Evaluation, PersonDay, ShoppingLine, Side, Violation } from './types';
import { varietyAndRules } from './variety';
import { pickSwaps } from './swaps';
import { WEEK_DAYS } from './weekPrefs';
import {
  HARD, MID_PLAN_TOPUP, PRE_SHOP_TOPUP, SAFETY_REASONS, SIDES, SIDE_MIN_GAP_KCAL, SNACK_MIN_FACTOR, SNACK_SKIP_ABOVE, VEG_SIDE_BELOW, VEG_SIDE_G, UNSAFE,
  ineligibleReason, recipeOf, rootSlot, slotName, slotServings, wantedServings, type Assignment, type Ctx
} from './context';

interface Demand { ingredientId: string; qty: number; order: number; date: ISODate; slotKey: string; day: number; mealType: MealType }

const emptyIntake = (): PersonDayIntake => ({ kcal: 0, proteinG: 0, carbG: 0, fatG: 0, sodiumMg: 0, addedSugarG: 0, produceGrams: 0, juiceGrams: 0, nova4Kcal: 0 });

export function evaluate(ctx: Ctx, a: Assignment, complete: boolean): Evaluation {
  const violations: Violation[] = [];
  let unsafe = 0;                       // leftovers eaten where they aren't safe (see UNSAFE)
  const warnings: string[] = [];
  let topUp = 0;
  const { s, cost } = ctx;
  const kcalPer = (rid: string) => Math.max(1, ctx.facts.get(rid)!.perServing.kcal);
  const dayAt = (d: number) => dayName(ctx.dates[d]!);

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
  if (milk) for (let d = ctx.fromDay; d < ctx.days; d++) for (const t of toddlers) addFood(d, t.id, milk, TODDLER_MILK_ML);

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
      const why = ineligibleReason(ctx, r, slot, true);
      if (why) {
        violations.push({ rule: 'leftover', message: `${slotName(slot)}: ${r.title} isn’t allowed there`, slotKey: slot.key });
        if (SAFETY_REASONS.has(why)) unsafe++;
      }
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
  // "or any vegetable/fruit" lines: the vegetable or fruit picked for each meal cooked
  const picks = pickSwaps(ctx, a, cooked);
  for (const [key, servings] of cooked) {
    if (a.get(key)?.type === 'cooked') continue;     // already in the fridge: nothing to buy
    const rid = recipeOf(a, key)!;
    const r = ctx.recipes.get(rid)!;
    const filled = new Map((picks.get(key) ?? []).map((p) => [p.lineId, p]));
    for (const l of ctx.lines.get(rid) ?? []) {
      if (!l.ingredientId || l.optional) continue;
      const p = filled.get(l.id);
      push(key, p?.ingredientId ?? l.ingredientId, ((p?.qtyBase ?? l.qtyBase) * servings) / r.servings);
    }
  }
  for (const x of sideDemand) push(x.key, x.ing.id, x.qty);
  for (const [key, grams] of vegSides) push(key, vegSide!.id, grams);
  if (milk && toddlers.length) {
    for (let d = ctx.fromDay; d < ctx.days; d++) {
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
    warnings.push(`${dayAt(0)} breakfast needs ${list} before the shopping trip`);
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
  const topUps: { name: string; by: ISODate }[] = [];
  const addPurchase = (ingId: string, qty: number, lastDate: ISODate) => {
    const ing = ctx.ingredients.get(ingId)!;
    const { expires, daysLeft } = ctx.bought.get(ingId)!;
    if (lastDate > expires) {
      // over a week, some fresh food can't last from one trip (the toddler's milk): it's bought again partway through
      if (ctx.days > WEEK_DAYS) { topUps.push({ name: ing.name, by: expires }); topUp += MID_PLAN_TOPUP; }
      else violations.push({ rule: 'keeps', message: `${ing.name} bought on ${dayAt(0)} won’t keep until ${dayName(lastDate)}` });
    }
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
  if (topUps.length) {
    const by = topUps.reduce((m, x) => (x.by < m ? x.by : m), topUps[0]!.by);
    const names = topUps.map((x) => x.name);
    const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    warnings.push(`Top up ${list} by ${dayName(by)} ${Number(by.slice(5, 7))}/${Number(by.slice(8))}: ${names.length === 1 ? 'it won’t' : 'they won’t'} keep from the shopping trip to the end of the plan`);
  }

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
  for (let d = 0; d < ctx.days; d++) {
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
          violations.push({ rule: 'calories', message: `On ${dayAt(d)}, ${who} would get ${Math.round(it.kcal)} calories (aim: about ${p.kcalRef})` });
        }
        if (produce < s.produceFloorPerPerson) violations.push({ rule: 'produce', message: `On ${dayAt(d)}, ${who} would get under ${s.produceFloorPerPerson} servings of fruit and vegetables` });
      }
    }
    const sc = householdDayScore(ppl);
    dayScores.push(sc);
    if (ppl.length) healthPen += healthPenaltyCents(sc, s.healthWeightCentsPerDay);
  }

  // 7. variety, favorites and house rules (PLAN §4.9)
  const rules = varietyAndRules(ctx, a, complete);
  violations.push(...rules.violations);
  const variety = rules.cents;

  const trueCost = cash + pantryUsed - credit;
  const score = trueCost + waste + healthPen + variety + topUp + HARD * violations.length + UNSAFE * unsafe;
  return {
    score, cashCents: cash, trueCostCents: trueCost, pantryUsedCents: pantryUsed, pantryValueUsedCents: pantryValue, creditCents: credit,
    wastePenaltyCents: waste, healthPenaltyCents: healthPen, varietyCents: variety, dayScores, personDays, violations,
    warnings: [...new Set(warnings)], shopping, usedExpiring, vegSides, sides, portions,
    swaps: new Map([...picks].map(([k, ps]) => [k, ps.map((p) => ({ lineId: p.lineId, ingredientId: p.ingredientId, name: ctx.ingredients.get(p.ingredientId)!.name, qtyBase: p.qtyBase, ...(p.chosen ? { chosen: true } : {}) }))]))
  };
}
