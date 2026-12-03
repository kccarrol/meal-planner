// Health score (PLAN §4.2): 0–100 per person per day, then a calorie-weighted household score
// converted to dollars with the health weight ($1.50/day by default).
// Partial-credit falloffs below are the M1 definitions; DESIGN §5.2 documents them.
import type { Cents } from '../data/schema';
import { PRODUCE_SERVING_G } from './nutrition';

export interface PersonDayIntake {
  kcal: number; proteinG: number; carbG: number; fatG: number;
  sodiumMg: number; addedSugarG: number;
  produceGrams: number;   // fruit/veg (not potatoes), excluding juice
  juiceGrams: number;     // counts as at most one serving a day
  nova4Kcal: number;      // kcal from ultra-processed ingredients
}

export interface HealthBreakdown { macro: number; produce: number; sodium: number; sugar: number; processing: number; total: number }

type Range = [number, number];
interface MacroTargets { carb: Range; fat: Range; protein: Range }

/** Acceptable macro ranges, % of calories (DRI AMDR). Adults are age ≥ 19 or `undefined`. */
export function macroTargets(ageYears?: number): MacroTargets {
  if (ageYears !== undefined && ageYears < 4) return { carb: [45, 65], fat: [30, 40], protein: [5, 20] };
  if (ageYears !== undefined && ageYears < 19) return { carb: [45, 65], fat: [25, 35], protein: [10, 30] };
  return { carb: [45, 65], fat: [20, 35], protein: [10, 35] };
}

/** Sodium limit by age, mg/day. */
export function sodiumLimitMg(ageYears?: number): number {
  if (ageYears === undefined || ageYears >= 14) return 2300;
  if (ageYears >= 9) return 1800;
  if (ageYears >= 4) return 1500;
  return 1200;
}

export const PRODUCE_TARGET_SERVINGS = 5;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** 1 inside the range, falling linearly to 0 at 10 percentage points outside it. */
function inRangeScore(pct: number, [lo, hi]: Range): number {
  const dist = pct < lo ? lo - pct : pct > hi ? pct - hi : 0;
  return clamp01(1 - dist / 10);
}

/** 1 at or under `full`, falling linearly to 0 at `zero`. */
function underScore(x: number, full: number, zero: number): number {
  if (x <= full) return 1;
  return clamp01(1 - (x - full) / (zero - full));
}

export function personDayScore(d: PersonDayIntake, ageYears?: number): HealthBreakdown {
  if (d.kcal <= 0) return { macro: 0, produce: 0, sodium: 0, sugar: 0, processing: 0, total: 0 };
  const t = macroTargets(ageYears);
  const pct = (g: number, kcalPerG: number) => (g * kcalPerG * 100) / d.kcal;
  const macro = 25 * (inRangeScore(pct(d.carbG, 4), t.carb) + inRangeScore(pct(d.fatG, 9), t.fat) + inRangeScore(pct(d.proteinG, 4), t.protein)) / 3;

  const servingG = ageYears !== undefined && ageYears < 4 ? PRODUCE_SERVING_G.age1to3 : PRODUCE_SERVING_G.adult;
  const servings = d.produceGrams / servingG + Math.min(1, d.juiceGrams / servingG);
  const produce = 25 * clamp01(servings / PRODUCE_TARGET_SERVINGS);

  const limit = sodiumLimitMg(ageYears);
  const sodium = 20 * underScore(d.sodiumMg, limit, 2 * limit);
  const sugar = 15 * underScore(pct(d.addedSugarG, 4), 10, 25);
  const processing = 15 * underScore((d.nova4Kcal * 100) / d.kcal, 20, 60);

  const total = macro + produce + sodium + sugar + processing;
  return { macro, produce, sodium, sugar, processing, total };
}

/** Fruit/veg servings for the produce floor (≥ 2 per person per day, a hard rule). */
export function produceServingsFor(d: Pick<PersonDayIntake, 'produceGrams' | 'juiceGrams'>, ageYears?: number): number {
  const servingG = ageYears !== undefined && ageYears < 4 ? PRODUCE_SERVING_G.age1to3 : PRODUCE_SERVING_G.adult;
  return d.produceGrams / servingG + Math.min(1, d.juiceGrams / servingG);
}

/** Calorie-weighted household score for one day (DESIGN §5, example E6). */
export function householdDayScore(people: { kcalRef: number; score: number }[]): number {
  const w = people.reduce((s, p) => s + p.kcalRef, 0);
  if (w <= 0) return 0;
  return people.reduce((s, p) => s + p.kcalRef * p.score, 0) / w;
}

/** Dollar penalty for one day: weight × (100 − score) / 100. Never more than the weight. */
export function healthPenaltyCents(dayScore: number, healthWeightCentsPerDay: Cents): number {
  return (healthWeightCentsPerDay * (100 - Math.min(100, Math.max(0, dayScore)))) / 100;
}

/** The word shown in the UI (DESIGN §1a: health is a word, not a number). */
export function healthWord(score: number): 'Great' | 'Good' | 'Fair' | 'Needs work' {
  if (score >= 85) return 'Great';
  if (score >= 70) return 'Good';
  if (score >= 55) return 'Fair';
  return 'Needs work';
}
