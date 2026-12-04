// Inventory: lots with estimated expiry, have/low/out staples, the pantry list and the weekly pantry check (INV-1…10).
import type { Id, Ingredient, InventoryLot, ISODate, Location, Price } from './schema';
import { addDays, daysBetween } from '../domain/dates';
import { estimateExpiry } from '../domain/shelfLife';
import { normalizeUnit, toBase, UNITS } from '../domain/units';
import type { MealPlannerDB } from './db';

export const newId = (): Id => globalThis.crypto.randomUUID();
export const LOCATIONS: Location[] = ['fridge', 'freezer', 'pantry', 'spice'];
export const LOCATION_LABEL: Record<Location, string> = { fridge: 'Fridge', freezer: 'Freezer', pantry: 'Pantry', spice: 'Spices' };

/** Where an ingredient usually lives: the place it keeps longest that fits its aisle. */
export function defaultLocation(ing: Pick<Ingredient, 'aisle' | 'shelfLifeDays'>): Location {
  const has = (l: Location) => (ing.shelfLifeDays[l] ?? 0) > 0;
  const prefer: Record<Ingredient['aisle'], Location[]> = {
    frozen: ['freezer', 'fridge'], spices: ['spice', 'pantry'], dairy: ['fridge', 'pantry'], meat: ['fridge', 'freezer'],
    produce: ['pantry', 'fridge'], bakery: ['pantry', 'fridge', 'freezer'], pantry: ['pantry', 'fridge', 'spice'], other: ['pantry', 'fridge']
  };
  // Produce that lists both prefers the fridge (berries, greens), unless the curated pantry life is longer (potatoes, onions).
  if (ing.aisle === 'produce' && has('fridge') && has('pantry')) return (ing.shelfLifeDays.pantry! >= ing.shelfLifeDays.fridge!) ? 'pantry' : 'fridge';
  return prefer[ing.aisle].find(has) ?? (Object.keys(ing.shelfLifeDays)[0] as Location | undefined) ?? 'pantry';
}

/** Units the add-item sheet offers for an ingredient: its own units first, then standard ones it can convert. */
export function unitsFor(ing: Pick<Ingredient, 'baseUnit' | 'unitMap'>): string[] {
  const own = Object.keys(ing.unitMap).filter((u) => u !== 'g' || ing.baseUnit !== 'count');
  const std = ing.baseUnit === 'g' ? ['oz', 'lb', 'g'] : ing.baseUnit === 'ml' ? ['cup', 'fl oz', 'quart', 'gallon', 'ml'] : ['count', 'lb', 'oz'];
  const all = ing.baseUnit === 'count' ? ['count', ...own.filter((u) => u !== 'oz' && u !== 'lb'), 'lb', 'oz'] : [...std, ...own];
  return [...new Set(all)].filter((u) => u === 'count' || toBase(1, u, ing) !== undefined);
}

export function qtyToBase(qty: number, unit: string, ing: Pick<Ingredient, 'baseUnit' | 'unitMap'>): number | undefined {
  if (unit === 'count') return ing.baseUnit === 'count' ? qty : undefined;
  return toBase(qty, unit, ing);
}

/** A short, kitchen-friendly amount: "6", "1.5 lb", "12 oz", "half gallon" style units. */
export function formatQty(qtyBase: number, ing: Pick<Ingredient, 'baseUnit' | 'name'>): string {
  const n = (x: number) => (Math.round(x * 10) / 10).toString();
  if (ing.baseUnit === 'count') return n(qtyBase);
  if (ing.baseUnit === 'g') {
    const lb = qtyBase / UNITS['lb']!.toBase;
    return lb >= 0.98 ? `${n(lb)} lb` : `${n(qtyBase / UNITS['oz']!.toBase)} oz`;
  }
  const gal = qtyBase / UNITS['gallon']!.toBase, qt = qtyBase / UNITS['quart']!.toBase;
  if (gal >= 0.98) return `${n(gal)} gal`;
  if (qt >= 0.98) return `${n(qt)} qt`;
  return `${n(qtyBase / UNITS[normalizeUnit('fl oz')!]!.toBase)} fl oz`;
}

/** Value of food on hand at the cheapest known price per base unit (for "about $86 of food"). */
export function lotValueCents(lot: InventoryLot, ing: Ingredient, prices: Price[]): number {
  if (lot.valueCents !== undefined) return lot.valueCents;
  if (ing.trackMode === 'status') return 0;
  const per = prices.filter((p) => p.ingredientId === ing.id && p.packageQtyBase > 0).map((p) => p.priceCents / p.packageQtyBase);
  return per.length ? Math.min(...per) * lot.qtyBase : 0;
}

export interface NewLot {
  ingredient: Ingredient; qtyBase: number; location: Location; addedAt: ISODate;
  expiresAt?: ISODate; status?: InventoryLot['status']; valueCents?: number;
}

export function makeLot(n: NewLot): InventoryLot {
  const lot: InventoryLot = {
    id: newId(), ingredientId: n.ingredient.id, qtyBase: n.ingredient.trackMode === 'status' ? 0 : n.qtyBase,
    location: n.location, addedAt: n.addedAt,
    expiresAt: n.expiresAt ?? estimateExpiry(n.ingredient, n.location, n.addedAt),
    expiryEstimated: n.expiresAt === undefined, frozen: n.location === 'freezer'
  };
  if (n.ingredient.trackMode === 'status') lot.status = n.status ?? 'have';
  if (n.valueCents !== undefined) lot.valueCents = n.valueCents;
  return lot;
}

/** Add a lot. Status-tracked staples keep one row per ingredient: adding one again just marks it "have". */
export async function addLot(db: MealPlannerDB, n: NewLot): Promise<InventoryLot> {
  if (n.ingredient.trackMode === 'status') {
    const existing = await db.inventoryLots.where('ingredientId').equals(n.ingredient.id).first();
    if (existing) {
      const status = n.status ?? 'have';
      await db.inventoryLots.update(existing.id, { status, location: n.location });
      return { ...existing, status, location: n.location };
    }
  }
  const lot = makeLot(n);
  await db.inventoryLots.add(lot);
  return lot;
}

export async function setStatus(db: MealPlannerDB, lotId: Id, status: NonNullable<InventoryLot['status']>): Promise<void> {
  await db.inventoryLots.update(lotId, { status });
}

export async function updateLot(db: MealPlannerDB, lotId: Id, changes: Partial<Pick<InventoryLot, 'qtyBase' | 'location' | 'expiresAt' | 'status'>>): Promise<void> {
  const patch: Partial<InventoryLot> = { ...changes };
  if (changes.expiresAt !== undefined) patch.expiryEstimated = false;
  if (changes.location !== undefined) patch.frozen = changes.location === 'freezer';
  await db.inventoryLots.update(lotId, patch);
}

export async function removeLot(db: MealPlannerDB, lotId: Id): Promise<void> {
  await db.inventoryLots.delete(lotId);
}

// ---------- The pantry list ----------
export type Badge = { kind: 'expired' | 'soon'; text: string } | null;
export interface PantryRow { lot: InventoryLot; ingredient: Ingredient; daysLeft: number; badge: Badge; amount: string; }

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
export function useByText(expiresAt: ISODate, today: ISODate): string {
  const d = daysBetween(today, expiresAt);
  if (d < 0) return 'Expired';
  if (d === 0) return 'Use today';
  if (d === 1) return 'Use by tomorrow';
  if (d < 7) return `Use by ${WEEKDAY.format(new Date(expiresAt + 'T00:00:00Z'))}`;
  return `Keeps ${d >= 60 ? `${Math.round(d / 30)} months` : `${Math.round(d / 7)} weeks`}`;
}

export function pantryRows(lots: InventoryLot[], byId: Map<Id, Ingredient>, today: ISODate, soonDays = 3): PantryRow[] {
  const rows: PantryRow[] = [];
  for (const lot of lots) {
    const ingredient = byId.get(lot.ingredientId);
    if (!ingredient) continue;
    const daysLeft = daysBetween(today, lot.expiresAt);
    const status = ingredient.trackMode === 'status';
    if (!status && lot.qtyBase <= 1e-6) continue;      // used up (kept in the database so a meal can be undone)
    const badge: Badge = status ? null
      : daysLeft < 0 ? { kind: 'expired', text: 'Expired' }
      : daysLeft <= soonDays ? { kind: 'soon', text: useByText(lot.expiresAt, today) } : null;
    rows.push({ lot, ingredient, daysLeft, badge, amount: status ? '' : formatQty(lot.qtyBase, ingredient) });
  }
  // Soonest to expire first; have/low/out staples after the rest, by name.
  return rows.sort((a, b) => {
    const sa = a.ingredient.trackMode === 'status' ? 1 : 0, sb = b.ingredient.trackMode === 'status' ? 1 : 0;
    return sa - sb || (sa ? a.ingredient.name.localeCompare(b.ingredient.name) : a.daysLeft - b.daysLeft || a.ingredient.name.localeCompare(b.ingredient.name));
  });
}

/** Weekly pantry check (INV-10): what's expired or about to, staples marked low, and fresh food that's been around a while. */
export function pantryCheckRows(rows: PantryRow[], today: ISODate, soonDays = 3): PantryRow[] {
  return rows.filter((r) => {
    if (r.ingredient.trackMode === 'status') return r.lot.status === 'low';
    if (r.daysLeft <= soonDays) return true;
    return r.lot.location === 'fridge' && daysBetween(r.lot.addedAt, today) >= 7 && r.ingredient.aisle === 'produce';
  });
}

export const dueDate = (today: ISODate, days: number) => addDays(today, days);
