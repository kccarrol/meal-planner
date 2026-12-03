// ISO 'YYYY-MM-DD' local dates (schema convention). All math is done in UTC to avoid DST drift.
import type { ISODate, Weekday } from '../data/schema';

const DAY_MS = 86_400_000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function toUtc(d: ISODate): number {
  const m = ISO_RE.exec(d);
  if (!m) throw new RangeError(`not an ISO date: ${d}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function fromUtc(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUtc(toUtc(d) + n * DAY_MS);
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

const WEEKDAYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function weekdayOf(d: ISODate): Weekday {
  return WEEKDAYS[new Date(toUtc(d)).getUTCDay()]!;
}

/** Local calendar date of a JS Date (for "today"). */
export function toISODate(date: Date): ISODate {
  const y = date.getFullYear(), m = date.getMonth() + 1, day = date.getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** First day of the plan week (Sat→Fri by default) that contains `d`. */
export function weekStart(d: ISODate, startDay: Weekday = 'sat'): ISODate {
  const back = (WEEKDAYS.indexOf(weekdayOf(d)) - WEEKDAYS.indexOf(startDay) + 7) % 7;
  return addDays(d, -back);
}
