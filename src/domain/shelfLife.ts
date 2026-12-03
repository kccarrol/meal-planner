// Shelf-life estimates (INV-3) and the "does it keep past the plan?" rule (PLAN §4.1, DESIGN §5).
import type { ISODate, Ingredient, Location } from '../data/schema';
import { addDays, daysBetween } from './dates';

/** Used when the catalog has no figure for that location. Deliberately cautious. */
export const DEFAULT_SHELF_LIFE_DAYS: Record<Location, number> = { pantry: 180, fridge: 7, freezer: 90, spice: 365 };
export const DEFAULT_LEFTOVER_DAYS = 4;
export const FROZEN_LEFTOVER_DAYS = 60;

export function shelfLifeDays(ing: Pick<Ingredient, 'shelfLifeDays'>, location: Location): number {
  return ing.shelfLifeDays[location] ?? DEFAULT_SHELF_LIFE_DAYS[location];
}

/** Estimated use-by date for a purchase or pantry entry. */
export function estimateExpiry(ing: Pick<Ingredient, 'shelfLifeDays'>, location: Location, addedAt: ISODate): ISODate {
  return addDays(addedAt, shelfLifeDays(ing, location));
}

/** Use-by date for cooked leftovers (fridge) or a frozen portion. */
export function leftoverExpiry(cookedOn: ISODate, frozen: boolean, leftoverShelfLifeDays = DEFAULT_LEFTOVER_DAYS): ISODate {
  return addDays(cookedOn, frozen ? FROZEN_LEFTOVER_DAYS : leftoverShelfLifeDays);
}

/** Days of life left after the plan's last day (negative = spoils during the plan). */
export function daysLeftAfterPlan(expiresAt: ISODate, planEnd: ISODate): number {
  return daysBetween(planEnd, expiresAt);
}

/** Food "keeps" only with ≥ threshold days left after the plan ends (default 4). */
export function keepsPastPlan(expiresAt: ISODate, planEnd: ISODate, thresholdDays = 4): boolean {
  return daysLeftAfterPlan(expiresAt, planEnd) >= thresholdDays;
}

/** "Use soon" list: expiring within `withinDays` of today (and not yet expired). */
export function isExpiringSoon(expiresAt: ISODate, today: ISODate, withinDays = 3): boolean {
  const d = daysBetween(today, expiresAt);
  return d >= 0 && d <= withinDays;
}
