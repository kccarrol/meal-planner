// Money is always integer cents (schema convention). Round only at the edges.
import type { Cents } from '../data/schema';

/** Round a fractional cent amount to whole cents (half away from zero). */
export function roundCents(x: number): Cents {
  return Math.sign(x) * Math.round(Math.abs(x));
}

/** "$1.20", "-$0.58". Always shows cents (DESIGN §7). */
export function formatCents(c: Cents): string {
  const sign = c < 0 ? '-' : '';
  const abs = Math.abs(Math.round(c));
  const dollars = Math.floor(abs / 100).toLocaleString('en-US');
  return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
}

/** Price per base unit (cents per g | ml | count). */
export function unitPrice(priceCents: Cents, packageQtyBase: number): number {
  if (packageQtyBase <= 0) throw new RangeError('package size must be > 0');
  return priceCents / packageQtyBase;
}
