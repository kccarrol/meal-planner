// True-cost model (PLAN §4.1, DESIGN §5). All amounts in cents.
//   trueCost = cash + drawdown(owned food used that keeps) × carryover − credit(bought surplus that keeps) × carryover
//   score adds wasteAversion × owned food that spoils unused (a preference, not money).
import type { Cents } from '../data/schema';

export interface CostSettings {
  carryover: number;      // pantryCarryoverFactor, 0.8 (0 = cash-tight week)
  keepsDays: number;      // 4
  wasteAversion: number;  // 0.5
}

export const DEFAULT_COST: CostSettings = { carryover: 0.8, keepsDays: 4, wasteAversion: 0.5 };

const keeps = (daysLeftAfterPlan: number, s: CostSettings) => daysLeftAfterPlan >= s.keepsDays;

/** Cost of using owned food: free if it wouldn't keep past the plan, else carryover × value. */
export function drawdownCents(valueCents: number, daysLeftAfterPlan: number, s: CostSettings = DEFAULT_COST): number {
  return keeps(daysLeftAfterPlan, s) ? valueCents * s.carryover : 0;
}

/** Credit for purchased surplus that keeps past the plan. Surplus that spoils earns nothing (that alone prices the waste). */
export function carryoverCreditCents(valueCents: number, daysLeftAfterPlan: number, s: CostSettings = DEFAULT_COST): number {
  return keeps(daysLeftAfterPlan, s) ? valueCents * s.carryover : 0;
}

/** Penalty (not cash) for OWNED food left to spoil during the plan. */
export function wastePenaltyCents(valueCents: number, s: CostSettings = DEFAULT_COST): number {
  return valueCents * s.wasteAversion;
}

export interface CostLedger {
  cashCents: Cents;
  drawdownCents: number;
  creditCents: number;
  wastePenaltyCents: number;
}

export const emptyLedger = (): CostLedger => ({ cashCents: 0, drawdownCents: 0, creditCents: 0, wastePenaltyCents: 0 });

export function trueCostCents(l: CostLedger): number {
  return l.cashCents + l.drawdownCents - l.creditCents;
}

/** The money part of the planner's score (health, variety and favorites are added by the planner). */
export function costScoreCents(l: CostLedger): number {
  return trueCostCents(l) + l.wastePenaltyCents;
}
