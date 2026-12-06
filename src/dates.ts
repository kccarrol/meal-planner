const pad = (n: number) => String(n).padStart(2, '0');
export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => toISO(new Date());

function addDays(iso: string, n: number): Date {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d + n);
}

/** "Sat 6 Dec" for day `n` of a plan starting on `start`. */
export const dayLabel = (start: string, n: number) =>
  addDays(start, n).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** Which day of the plan today is (negative before it starts). */
export const dayIndex = (start: string, today = todayISO()) =>
  Math.round((addDays(today, 0).getTime() - addDays(start, 0).getTime()) / 86_400_000);
