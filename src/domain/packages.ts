// Cheapest package mix (PLAN §4.1 "Package rounding", PRICE-2). Picks the combination of package
// sizes that covers a need with the lowest TRUE cost: cash minus carryover credit for surplus that keeps.
import type { Cents } from '../data/schema';
import { carryoverCreditCents, DEFAULT_COST, type CostSettings } from './cost';

export interface PackageOption { id: string; qtyBase: number; priceCents: Cents }

export interface PackageMix {
  counts: { id: string; count: number }[];
  qtyBase: number;
  cashCents: Cents;
  surplusQtyBase: number;
  creditCents: number;
  trueCostCents: number;
}

const MAX_PACKAGES = 24;
const EPS = 1e-6; // float tolerance when adding package sizes

/**
 * @param surplusDaysLeftAfterPlan life left after the plan ends for any surplus (decides whether it earns credit)
 * Surplus is valued at the mix's average price per base unit.
 * Ties go to less cash, then fewer packages. Returns undefined if there are no options.
 */
export function cheapestMix(
  needQtyBase: number,
  options: PackageOption[],
  surplusDaysLeftAfterPlan: number,
  s: CostSettings = DEFAULT_COST
): PackageMix | undefined {
  const opts = options.filter((o) => o.qtyBase > 0 && o.priceCents >= 0);
  if (opts.length === 0) return undefined;
  if (needQtyBase <= 0) {
    return { counts: [], qtyBase: 0, cashCents: 0, surplusQtyBase: 0, creditCents: 0, trueCostCents: 0 };
  }

  let best: PackageMix | undefined;
  const counts = new Array<number>(opts.length).fill(0);

  const evaluate = (qty: number, cash: number) => {
    const surplus = Math.max(0, qty - needQtyBase);
    const credit = carryoverCreditCents((surplus * cash) / qty, surplusDaysLeftAfterPlan, s);
    const mix: PackageMix = {
      counts: opts.map((o, i) => ({ id: o.id, count: counts[i]! })).filter((c) => c.count > 0),
      qtyBase: qty, cashCents: cash, surplusQtyBase: surplus, creditCents: credit, trueCostCents: cash - credit
    };
    const n = (m: PackageMix) => m.counts.reduce((a, c) => a + c.count, 0);
    if (
      !best ||
      mix.trueCostCents < best.trueCostCents - 1e-9 ||
      (Math.abs(mix.trueCostCents - best.trueCostCents) <= 1e-9 &&
        (mix.cashCents < best.cashCents || (mix.cashCents === best.cashCents && n(mix) < n(best))))
    ) best = mix;
  };

  // Depth-first over options; stop adding once the need is covered (any more would only add surplus).
  const walk = (i: number, qty: number, cash: number, used: number) => {
    if (qty >= needQtyBase - EPS) { evaluate(qty, cash); return; }
    if (i === opts.length || used >= MAX_PACKAGES) return;
    const o = opts[i]!;
    const maxHere = Math.min(MAX_PACKAGES - used, Math.ceil((needQtyBase - qty - EPS) / o.qtyBase));
    for (let c = maxHere; c >= 0; c--) {
      counts[i] = c;
      walk(i + 1, qty + c * o.qtyBase, cash + c * o.priceCents, used + c);
    }
    counts[i] = 0;
  };
  walk(0, 0, 0, 0);
  return best;
}
