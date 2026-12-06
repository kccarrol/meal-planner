// The shopping list (SHOP-1…8): split by store and aisle; checking an item off puts it in the pantry at its estimated
// price without asking anything (DESIGN §1a rule 7); a price can be corrected by tapping it.
import type { MealPlannerDB } from './db';
import { newId } from './ids';
import { defaultLocation, formatQty, makeLot } from './inventory';
import type { AisleCategory, Id, Ingredient, ISODate, Location, PlannedMeal, RecipeIngredient, ShoppingItem, Store } from './schema';
import { estimateExpiry } from '../domain/shelfLife';

export const AISLE_ORDER: AisleCategory[] = ['produce', 'bakery', 'meat', 'dairy', 'frozen', 'pantry', 'spices', 'other'];
export const AISLE_LABEL: Record<AisleCategory, string> = {
  produce: 'Produce', bakery: 'Bakery', meat: 'Meat & fish', dairy: 'Dairy & eggs', frozen: 'Frozen', pantry: 'Pantry', spices: 'Spices', other: 'Other'
};

export interface ListRow { item: ShoppingItem; name: string; amount: string; cents: number }
export interface StoreList { store: Store; aisles: { aisle: AisleCategory | 'extras'; label: string; rows: ListRow[] }[]; totalCents: number; inCartCents: number; left: number }

/** "2 × 1 lb", "pack of 18", "3 loose + 4 × pack of 6": what to pick up, in packages. */
export function packagesText(item: ShoppingItem, ing: Ingredient): string {
  if (!item.packages.length) return formatQty(item.qtyBase, ing);
  return item.packages.map((p) => {
    if (ing.trackMode === 'status') return p.count === 1 ? '1' : `${p.count}`;
    if (ing.baseUnit === 'count') return p.qtyBase === 1 ? `${p.count} loose` : p.count === 1 ? `pack of ${p.qtyBase}` : `${p.count} × pack of ${p.qtyBase}`;
    const size = formatQty(p.qtyBase, ing);
    return p.count === 1 ? size : `${p.count} × ${size}`;
  }).join(' + ');
}

/** The household's stores, or one plain "Store" before any are set up. */
export const orDefaultStore = (stores: Store[]): Store[] => (stores.length ? stores : [{ id: 'store', name: 'Store', sortOrder: 0 }]);

export const itemCents = (i: ShoppingItem) => i.actualCents ?? i.estCents;

/** The list for each store that has something on it, aisles in the store's order, then extras. */
export function storeLists(items: ShoppingItem[], byId: Map<Id, Ingredient>, stores: Store[]): StoreList[] {
  const out: StoreList[] = [];
  const known = new Set(stores.map((s) => s.id));
  const fallback = stores[0]?.id;
  for (const store of stores) {
    const mine = items.filter((i) => (known.has(i.storeId) ? i.storeId : fallback) === store.id);
    if (!mine.length) continue;
    const order = store.aisleOrder ?? AISLE_ORDER;
    const groups = new Map<AisleCategory, ListRow[]>();
    const extras: ListRow[] = [];
    for (const item of mine) {
      const ing = item.ingredientId ? byId.get(item.ingredientId) : undefined;
      if (!ing) { extras.push({ item, name: item.freeText ?? 'Item', amount: '', cents: itemCents(item) }); continue; }
      const row = { item, name: ing.name, amount: packagesText(item, ing), cents: itemCents(item) };
      groups.set(ing.aisle, [...(groups.get(ing.aisle) ?? []), row]);
    }
    const aisles: StoreList['aisles'] = [...groups.entries()]
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([aisle, rows]) => ({ aisle, label: AISLE_LABEL[aisle], rows: rows.sort((x, y) => x.name.localeCompare(y.name)) }));
    if (extras.length) aisles.push({ aisle: 'extras', label: 'Also get', rows: extras });
    const planned = mine.filter((i) => !i.isExtra);
    out.push({
      store, aisles,
      totalCents: planned.reduce((t, i) => t + itemCents(i), 0),
      inCartCents: planned.filter((i) => i.state === 'bought').reduce((t, i) => t + itemCents(i), 0),
      left: mine.filter((i) => i.state === 'open').length
    });
  }
  return out;
}

/** The last day the plan uses each ingredient (in a meal cooked from it, or as a staple side). */
export function lastUses(meals: PlannedMeal[], lines: RecipeIngredient[]): Map<Id, ISODate> {
  const byRecipe = new Map<Id, Id[]>();
  for (const l of lines) if (l.ingredientId && !l.optional) byRecipe.set(l.recipeId, [...(byRecipe.get(l.recipeId) ?? []), l.ingredientId]);
  const last = new Map<Id, ISODate>();
  const note = (id: Id, d: ISODate) => { if (!last.has(id) || d > last.get(id)!) last.set(id, d); };
  for (const m of meals) {
    if (m.outcome === 'skipped' || m.outcome === 'ateOut') continue;
    if (m.side) note(m.side.ingredientId, m.date);
    if (m.kind === 'recipe' && m.recipeId) for (const id of byRecipe.get(m.recipeId) ?? []) note(id, m.date);
  }
  return last;
}

async function lastUse(db: MealPlannerDB, planId: Id, ingredientId: Id): Promise<ISODate | undefined> {
  const meals = await db.plannedMeals.where('planId').equals(planId).toArray();
  const ids = [...new Set(meals.map((m) => m.recipeId).filter((x): x is Id => !!x))];
  const lines = await db.recipeIngredients.where('recipeId').anyOf(ids).toArray();
  return lastUses(meals, lines).get(ingredientId);
}

/**
 * Where bought food should go: its usual place, or the freezer when the plan needs it after it would go off there
 * (ground turkey for Thursday, bought Saturday). The planner counts on that, so the list says "Freeze some".
 */
export function storageFor(ing: Ingredient, today: ISODate, lastUseOn?: ISODate): Location {
  const usual = defaultLocation(ing);
  if (!lastUseOn || usual === 'freezer' || !(ing.shelfLifeDays.freezer)) return usual;
  return estimateExpiry(ing, usual, today) < lastUseOn ? 'freezer' : usual;
}

/** Check an item off (it goes into the pantry) or back on (it comes out again). */
export async function toggleBought(db: MealPlannerDB, itemId: Id, today: ISODate): Promise<void> {
  await db.transaction('rw', [db.shoppingItems, db.inventoryLots, db.ingredients, db.plannedMeals, db.recipeIngredients], async () => {
    const item = await db.shoppingItems.get(itemId);
    if (!item) return;
    if (item.state === 'bought') {
      if (item.lotId) await db.inventoryLots.delete(item.lotId);
      await db.shoppingItems.update(itemId, { state: 'open', lotId: undefined, boughtStoreId: undefined });
      return;
    }
    const ing = item.ingredientId ? await db.ingredients.get(item.ingredientId) : undefined;
    let lotId: Id | undefined;
    if (ing) {
      const qty = item.packages.reduce((t, p) => t + p.qtyBase * p.count, 0) || item.qtyBase;
      if (ing.trackMode === 'status') {
        // one have/low/out row per staple: buying it means "have"
        const existing = await db.inventoryLots.where('ingredientId').equals(ing.id).first();
        if (existing) await db.inventoryLots.update(existing.id, { status: 'have' });
        else { const lot = makeLot({ ingredient: ing, qtyBase: 0, location: defaultLocation(ing), addedAt: today, status: 'have' }); await db.inventoryLots.add(lot); }
      } else {
        const location = storageFor(ing, today, await lastUse(db, item.planId, ing.id));
        const lot = makeLot({ ingredient: ing, qtyBase: qty, location, addedAt: today, valueCents: itemCents(item) });
        await db.inventoryLots.add(lot);
        lotId = lot.id;
      }
    }
    await db.shoppingItems.update(itemId, { state: 'bought', lotId, boughtStoreId: item.storeId });
  });
}

/** Correct a price (tap the price). It's remembered for future plans as this store's price for that amount. */
export async function setPrice(db: MealPlannerDB, itemId: Id, cents: number, today: ISODate): Promise<void> {
  await db.transaction('rw', [db.shoppingItems, db.inventoryLots, db.prices], async () => {
    const item = await db.shoppingItems.get(itemId);
    if (!item) return;
    await db.shoppingItems.update(itemId, { actualCents: cents });
    if (item.lotId) await db.inventoryLots.update(item.lotId, { valueCents: cents });
    if (item.ingredientId && item.packages.length === 1) {
      const p = item.packages[0]!;
      await db.prices.add({
        id: newId(), ingredientId: item.ingredientId, storeId: item.storeId, priceCents: Math.round(cents / p.count),
        packageQtyBase: p.qtyBase, observedAt: today, source: 'checkoff'
      });
    }
  });
}

/** Something not in the plan (paper towels). Not counted in the plan's cost. */
export async function addExtra(db: MealPlannerDB, planId: Id, storeId: Id, text: string): Promise<void> {
  const freeText = text.trim();
  if (!freeText) return;
  await db.shoppingItems.add({ id: newId(), planId, freeText, storeId, qtyBase: 0, packages: [], estCents: 0, state: 'open', isExtra: true });
}

export async function removeItem(db: MealPlannerDB, itemId: Id): Promise<void> {
  const item = await db.shoppingItems.get(itemId);
  if (item?.isExtra) await db.shoppingItems.delete(itemId);
}

/** "Done shopping": whatever is still unchecked wasn't bought (SHOP-8). Returns the planned items not bought. */
export async function doneShopping(db: MealPlannerDB, planId: Id, today: ISODate): Promise<ShoppingItem[]> {
  return db.transaction('rw', [db.shoppingItems, db.mealPlans], async () => {
    const open = (await db.shoppingItems.where('planId').equals(planId).toArray()).filter((i) => i.state === 'open');
    for (const i of open) await db.shoppingItems.update(i.id, { state: 'notBought' });
    await db.mealPlans.update(planId, { doneShoppingAt: today });
    return open.filter((i) => !i.isExtra);
  });
}

/** The list as plain text, to paste into a message or notes app: store, aisle headings, then "- name: amount". */
export function listText(lists: StoreList[], heading?: string): string {
  const out: string[] = heading ? [heading] : [];
  for (const l of lists) {
    if (lists.length > 1) out.push('', l.store.name.toUpperCase());
    for (const a of l.aisles) {
      out.push('', a.label);
      for (const r of a.rows) out.push(`- ${r.name}${r.amount ? `: ${r.amount}` : ''}`);
    }
  }
  return out.join('\n').trim();
}
