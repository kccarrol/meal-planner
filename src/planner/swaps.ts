// "Or any vegetable / fruit" recipe lines: the dish names a default (12 oz frozen broccoli), and the planner fills the
// line for each meal from the household's pool, so the vegetable or fruit follows the week, not the recipe.
// Order of preference: food already owned (soonest use-by first), then what's left of a package bought earlier in the
// plan, then a fresh purchase, taking turns among the cheapest few so the week isn't all the same vegetable.
import type { Allergen, ISODate, Ingredient, InventoryLot, RecipeIngredient, SwapGroup } from '../data/schema';
import { isYoung } from '../domain/portions';
import type { Assignment, Ctx } from './context';
import type { SlotDef } from './types';
import { recipeOf } from './context';

/** Purchases rotate among this many of the cheapest vegetables (or fruits) per gram. */
export const SWAP_ROTATION = 3;

/** A filled line: the ingredient and the amount standing in for the line's amount (for the recipe as written). */
export interface Pick { lineId: string; ingredientId: string; qtyBase: number; defaultId: string; chosen?: boolean }

/**
 * What a flexible line may use at this slot: its default (unless the household ruled it out), then the pool, cheapest
 * first; nothing a young child eating here must avoid.
 */
export function lineCandidates(ctx: Ctx, l: RecipeIngredient, slot: SlotDef): Ingredient[] {
  const def = ctx.ingredients.get(l.ingredientId!)!;
  const young = slot.people.some(isYoung);
  const defOk = !ctx.s.excludedIngredientIds.includes(def.id) && !def.allergens.some((x) => ctx.s.allergies.includes(x));
  return [...(defOk ? [def] : []), ...ctx.swapPools[l.swap!].filter((i) => i.id !== def.id)]
    .filter((i) => !(young && i.youngChildHazard === 'avoid'));
}

export const gramsOf = (ing: Ingredient, qty: number) => (ing.baseUnit === 'count' ? qty * (ing.gramsPerCount ?? 0) : qty);
const fromGrams = (ing: Ingredient, g: number) => (ing.baseUnit === 'count' ? g / Math.max(1, ing.gramsPerCount ?? 1) : g);

/** The same weight of another vegetable or fruit, in its own unit. Whole pieces are rounded up to the half. */
export function swapQty(from: Ingredient, to: Ingredient, qty: number): number {
  if (from.id === to.id) return qty;
  const q = fromGrams(to, gramsOf(from, qty));
  return to.baseUnit === 'count' ? Math.ceil(q * 2 - 1e-9) / 2 : Math.round(q * 10) / 10;
}

/** Can stand in for a line: weighable (grams or pieces of known weight), no household allergy, not excluded. */
export function swappable(i: Ingredient, allergies: Set<Allergen>, excluded: Set<string>): boolean {
  return (i.baseUnit === 'g' || (i.baseUnit === 'count' && !!i.gramsPerCount)) && i.trackMode === 'quantity'
    && !i.allergens.some((a) => allergies.has(a)) && !excluded.has(i.id);
}

/** Each pool, cheapest per gram first (only what has a price can be bought). */
export function swapPools(ingredients: Ingredient[], unitPrice: Map<string, number>, allergies: Set<Allergen>, excluded: Set<string>): Record<SwapGroup, Ingredient[]> {
  const perGram = (i: Ingredient) => unitPrice.get(i.id)! / Math.max(1e-6, gramsOf(i, 1));
  const pool = (g: SwapGroup) => ingredients
    .filter((i) => i.swapGroup === g && unitPrice.has(i.id) && swappable(i, allergies, excluded))
    .sort((a, b) => perGram(a) - perGram(b) || a.id.localeCompare(b.id));
  return { veg: pool('veg'), fruit: pool('fruit') };
}

/** Owned stock the picks may draw on: grams left in each lot, soonest use-by first. */
export function swapStock(inventory: InventoryLot[], ingredients: Map<string, Ingredient>): Map<string, { grams: number; expires: ISODate }[]> {
  const out = new Map<string, { grams: number; expires: ISODate }[]>();
  for (const l of inventory) {
    const ing = ingredients.get(l.ingredientId);
    if (!ing?.swapGroup || l.qtyBase <= 0 || l.leftoverOfMealId) continue;
    out.set(ing.id, [...(out.get(ing.id) ?? []), { grams: gramsOf(ing, l.qtyBase), expires: l.expiresAt }]);
  }
  for (const lots of out.values()) lots.sort((a, b) => a.expires.localeCompare(b.expires));
  return out;
}

/**
 * Fills every flexible line of every meal cooked in the plan, in the order they're cooked. `cooked` is cook slot →
 * servings made (leftovers included). Returns cook slot → picks.
 */
export function pickSwaps(ctx: Ctx, a: Assignment, cooked: Map<string, number>): Map<string, Pick[]> {
  const out = new Map<string, Pick[]>();
  if (!ctx.swapLines.size) return out;
  const stock = new Map([...ctx.swapStock].map(([k, v]) => [k, v.map((x) => ({ ...x }))]));
  const bought = new Map<string, number>();            // how many times each pool has been bought from
  const keys = [...cooked.keys()].filter((k) => a.get(k)?.type === 'recipe')
    .sort((x, y) => ctx.slotByKey.get(x)!.order - ctx.slotByKey.get(y)!.order);
  for (const key of keys) {
    const rid = recipeOf(a, key)!;
    const lines = ctx.swapLines.get(rid);
    if (!lines) continue;
    const slot = ctx.slotByKey.get(key)!;
    const r = ctx.recipes.get(rid)!;
    const share = cooked.get(key)! / Math.max(1, r.servings);
    const chosen = ctx.input.chosenSwaps?.[key] ?? {};
    const picks: Pick[] = [];
    for (const l of lines) {
      const def = ctx.ingredients.get(l.ingredientId!)!;
      const g = l.swap!;
      const cands = lineCandidates(ctx, l, slot);
      const need = gramsOf(def, l.qtyBase) * share;
      if (!cands.length || need <= 0) continue;
      const usable = (id: string) => (stock.get(id) ?? []).filter((x) => x.grams > 1e-6 && x.expires >= slot.date);
      const have = (id: string) => usable(id).reduce((t, x) => t + x.grams, 0);
      // 0. the household's own choice for this meal, when it's still allowed here
      let ing = cands.find((i) => i.id === chosen[l.id]);
      const isChosen = !!ing;
      // 1. what's already here and covers the meal, soonest use-by first
      if (!ing) {
        ing = cands.filter((i) => have(i.id) >= need * 0.9)
          .sort((x, y) => usable(x.id)[0]!.expires.localeCompare(usable(y.id)[0]!.expires))[0];
      }
      if (!ing) {
        // 2. a purchase, taking turns among the cheapest
        const priced = cands.filter((i) => ctx.unitPrice.has(i.id));
        const top = (priced.length ? priced : cands).slice(0, SWAP_ROTATION);
        const n = bought.get(g) ?? 0;
        bought.set(g, n + 1);
        ing = top[n % top.length]!;
      }
      // take from stock; whatever isn't there is bought, and the rest of its package joins the stock
      let left = need;
      for (const x of usable(ing.id)) {
        const t = Math.min(x.grams, left);
        x.grams -= t; left -= t;
        if (left <= 1e-6) break;
      }
      if (left > 1e-6) {
        const packs = [...(ctx.priceOptions.get(ing.id)?.values() ?? [])].flat().map((p) => gramsOf(ing!, p.qtyBase)).filter((q) => q > 0);
        const pack = packs.length ? Math.min(...packs) : left;
        const extra = Math.ceil(left / pack - 1e-9) * pack - left;
        if (extra > 1e-6) {
          const lots = stock.get(ing.id) ?? [];
          lots.push({ grams: extra, expires: ctx.bought.get(ing.id)?.expires ?? slot.date });
          lots.sort((x, y) => x.expires.localeCompare(y.expires));
          stock.set(ing.id, lots);
        }
      }
      picks.push({ lineId: l.id, ingredientId: ing.id, qtyBase: swapQty(def, ing, l.qtyBase), defaultId: def.id, ...(isChosen ? { chosen: true } : {}) });
    }
    if (picks.length) out.set(key, picks);
  }
  return out;
}
