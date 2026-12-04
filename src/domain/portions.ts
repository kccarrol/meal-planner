// Portions by calorie need (PLAN §4.3, example E8) and the calorie-band safety floor.
import type { Adult, Child, MealType, Settings } from '../data/schema';

export const BREASTFEEDING_EXTRA_KCAL = 400;

/** Approximate daily calories by child age (moderately active; general guidance, not medical advice). */
export function childKcalRef(ageYears: number): number {
  if (ageYears < 1) return 0;          // infants: not planned
  if (ageYears < 4) return 1000;
  if (ageYears < 9) return 1400;
  if (ageYears < 14) return 1800;
  return 2200;
}

export interface Person { id: string; kind: 'adult' | 'child'; ageYears?: number; kcalRef: number }

/** Under-4s: smaller portions, no choking hazards, and a daily cup or two of milk. */
export function isYoung(p: Pick<Person, 'kind' | 'ageYears'>): boolean { return p.kind === 'child' && (p.ageYears ?? 99) < 4; }

/** About 2 cups of whole milk a day for ages 1–3 (PLAN §4.2), planned and taken from the pantry with breakfast. */
export const TODDLER_MILK_ML = 473;

/** Catalog staples the planner adds on its own: the toddler's milk and the frozen-veg side with light dinners. */
export const STAPLE = { milk: 'whole milk', vegSide: 'frozen mixed vegetables' } as const;

/** Everyone the planner feeds, with their daily calorie reference. Excluded children are left out. */
export function plannedPeople(s: Pick<Settings, 'adults' | 'kids'>): Person[] {
  const adults = s.adults.map((a: Adult): Person => ({
    id: a.id, kind: 'adult', kcalRef: a.kcalRef + (a.breastfeeding ? BREASTFEEDING_EXTRA_KCAL : 0)
  }));
  const kids = s.kids
    .filter((k: Child) => k.includeInPlans && k.ageYears >= 1)
    .map((k: Child): Person => ({ id: k.id, kind: 'child', ageYears: k.ageYears, kcalRef: childKcalRef(k.ageYears) }));
  return [...adults, ...kids];
}

export const SLOT_SHARES: Record<'adult' | 'young', Record<MealType, number>> = {
  adult: { breakfast: 0.25, lunch: 0.3, dinner: 0.35, snack: 0.1 },
  young: { breakfast: 0.2, lunch: 0.25, dinner: 0.25, snack: 0.3 } // ages 1–3: snacks include milk
};

export function slotShare(p: Person, slot: MealType): number {
  const young = p.kind === 'child' && (p.ageYears ?? 99) < 4;
  return SLOT_SHARES[young ? 'young' : 'adult'][slot];
}

/** Servings of a recipe for one person at one meal. */
export function servingsFor(p: Person, slot: MealType, recipeKcalPerServing: number): number {
  if (recipeKcalPerServing <= 0) return 0;
  return (p.kcalRef * slotShare(p, slot)) / recipeKcalPerServing;
}

/** Total servings for a group and the recipe scale relative to its stated servings. */
export function mealPortions(people: Person[], slot: MealType, recipeKcalPerServing: number, recipeServings: number) {
  const portions = people.map((p) => ({ personId: p.id, servings: servingsFor(p, slot, recipeKcalPerServing) }));
  const total = portions.reduce((s, x) => s + x.servings, 0);
  return { portions, totalServings: total, scale: recipeServings > 0 ? total / recipeServings : 0 };
}

/** Hard rule: daily calories within the band (85–115% by default) of the person's reference. */
export function withinCalorieBand(actualKcal: number, kcalRef: number, band: [number, number] = [0.85, 1.15]): boolean {
  if (kcalRef <= 0) return true;
  const r = actualKcal / kcalRef;
  return r >= band[0] && r <= band[1];
}
