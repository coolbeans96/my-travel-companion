import type { IsoDate } from './schema';

export function newId(prefix = ''): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return prefix + Date.now().toString(36) + rand;
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: unknown): s is IsoDate {
  if (typeof s !== 'string' || !ISO_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function toUtc(s: IsoDate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(s: IsoDate, n: number): IsoDate {
  const dt = toUtc(s);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 864e5);
}

/** Inclusive list of dates. */
export function dateRange(start: IsoDate, end: IsoDate): IsoDate[] {
  const n = daysBetween(start, end);
  return Array.from({ length: n + 1 }, (_, i) => addDays(start, i));
}

export function localToday(): IsoDate {
  const d = new Date();
  return (
    d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  );
}

export function fmtDate(s: IsoDate, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
  if (!isIsoDate(s)) return '';
  return toUtc(s).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
}

export function fmtDateRange(a: IsoDate, b: IsoDate): string {
  if (!isIsoDate(a) || !isIsoDate(b)) return '';
  const A = toUtc(a), B = toUtc(b);
  const sameYear = A.getUTCFullYear() === B.getUTCFullYear();
  const sameMonth = sameYear && A.getUTCMonth() === B.getUTCMonth();
  const day = (d: Date) => d.getUTCDate();
  const mon = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
  if (sameMonth) return `${day(A)} to ${day(B)} ${mon(B)} ${B.getUTCFullYear()}`;
  if (sameYear) return `${day(A)} ${mon(A)} to ${day(B)} ${mon(B)} ${B.getUTCFullYear()}`;
  return `${day(A)} ${mon(A)} ${A.getUTCFullYear()} to ${day(B)} ${mon(B)} ${B.getUTCFullYear()}`;
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The year of a date written without one ("05-13"), for a trip starting on
 * `start`: up to two months before the trip, or else after it. A weekday that
 * only fits the year before (booked well ahead) says it's that one.
 */
export function yearFor(monthDay: string, start: IsoDate, weekday = ''): number {
  const y = Number(start.slice(0, 4));
  const from = addDays(start, -60);
  const near = [y - 1, y, y + 1].find((n) => `${n}-${monthDay}` >= from) ?? y;
  const fits = (n: number) => fmtDate(`${n}-${monthDay}`, { weekday: 'short' }) === weekday;
  return weekday && !fits(near) && fits(near - 1) ? near - 1 : near;
}

/** Only allow http(s) links into the app. */
export function safeUrl(u: unknown): string {
  return typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : '';
}

export function slugify(s: string): string {
  return (
    s
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'trip'
  );
}
