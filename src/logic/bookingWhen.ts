import type { Booking, Id, IsoDate, Trip } from '../model/schema';
import { addDays, daysBetween, fmtDate, isIsoDate, MONTHS, yearFor } from '../model/util';
import { clockTimes, kindIcon, ticketTimes } from './bookings';

/**
 * When a booking is: the dates, times and places filled in on its form.
 *
 * They live in the booking's own date line ("Thu 13 May 23:55 → Fri 14 May 06:40"),
 * which the app writes and reads back, so older app versions show them as before.
 * A line the app would not have written itself is the owner's own wording and is kept.
 */
export interface When {
  d1: IsoDate | '';
  t1: string;
  /** Where a journey starts, or where a dinner or tour is. */
  p1: string;
  d2: IsoDate | '';
  t2: string;
  p2: string;
}

export const NO_WHEN: When = { d1: '', t1: '', p1: '', d2: '', t2: '', p2: '' };

/** Which form a booking gets: departs and arrives, pick-up and return, check-in and check-out, or one date. */
export type Shape = 'journey' | 'hire' | 'stay' | 'event';

export function shapeOf(b: Pick<Booking, 'kind' | 'title'>): Shape {
  const text = b.kind || b.title;
  const icon = kindIcon(text);
  if (icon === '🏨') return 'stay';
  if (icon === '🚗' && /\b(hire|rent)/i.test(text)) return 'hire';
  return ['✈️', '🚆', '🚌', '⛴️', '🚗'].includes(icon) ? 'journey' : 'event';
}

/** What the lone end time is called when there is no start time to show it by. */
const END_WORD: Record<Shape, string> = { journey: 'arrives', hire: 'return', stay: 'out', event: '' };

const dateText = (d: IsoDate) => `${fmtDate(d, { weekday: 'short' })} ${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const join = (parts: string[], by: string) => parts.filter(Boolean).join(by);

export function writeLine(shape: Shape, w: When): string {
  const p1 = w.p1.trim(), p2 = w.p2.trim();
  const say = (d: string) => (d ? dateText(d) : '');
  if (shape === 'event') {
    const d1 = w.d1 || w.d2;
    return d1 && w.d2 && w.d2 !== d1
      ? join([`${join([say(d1), w.t1], ' ')} → ${say(w.d2)}`, p1], ' · ')
      : join([say(d1), w.t1, p1], ' · ');
  }
  let head: string[];
  if (w.d2 && w.d2 !== w.d1) head = [`${join([say(w.d1), w.t1], ' ')} → ${join([say(w.d2), w.t2], ' ')}`.trim()];
  else head = [say(w.d1), w.t1 && w.t2 ? `${w.t1} → ${w.t2}` : w.t2 ? `${END_WORD[shape]} ${w.t2}` : w.t1];
  if (shape === 'stay') {
    const n = w.d1 && w.d2 ? daysBetween(w.d1, w.d2) : 0;
    return join([...head, n > 0 ? `${n} night${n === 1 ? '' : 's'}` : ''], ' · ');
  }
  return join([...head, p1 && p2 ? `${p1} → ${p2}` : p1 ? `from ${p1}` : p2 ? `to ${p2}` : ''], ' · ');
}

const MONTH = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DATES = new RegExp(`(?:\\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\\s+)?\\b(\\d{1,2})(?:\\s*(?:→|–|-|to)\\s*(\\d{1,2}))?\\s${MONTH}\\b`, 'g');

/** The one or two dates written in a line; none if they are unclear, or a weekday doesn't fit. */
function datesIn(line: string, start: IsoDate): { dates: IsoDate[]; endOnly: boolean } {
  const none = { dates: [], endOnly: false };
  const found: IsoDate[] = [];
  let endOnly = false;
  for (const m of line.matchAll(DATES)) {
    const month = MONTHS.indexOf(m[4].slice(0, 3)) + 1;
    const iso = (d: string) => {
      const md = `${String(month).padStart(2, '0')}-${d.padStart(2, '0')}`;
      return `${yearFor(md, start, m[1])}-${md}`;
    };
    const days = [m[2], ...(m[3] ? [m[3]] : [])].map(iso);
    if (!days.every(isIsoDate) || (m[1] && fmtDate(days[0], { weekday: 'short' }) !== m[1])) return none;
    if (!found.length) endOnly = /^(?:\d\d:\d\d )?→ $/.test(line.slice(0, m.index));
    found.push(...days);
  }
  if (found.length > 2 || (found.length === 2 && found[1] < found[0])) {
    // Crossing the date line, a journey can land the day before it left.
    if (found.length > 2 || daysBetween(found[0], found[1]) < -1) return none;
  }
  return { dates: found, endOnly: endOnly && found.length === 1 };
}

/** The form's boxes for a saved booking: from its date line, or else its ticked days. */
export function readWhen(trip: Trip, shape: Shape, b: Booking): When {
  const line = b.dateLine;
  const w: When = { ...NO_WHEN };
  const { dates, endOnly } = datesIn(line, trip.startDate);
  if (endOnly) w.d2 = dates[0];
  else if (dates.length) [w.d1, w.d2] = [dates[0], dates[1] ?? ''];
  else {
    const ticked = trip.days.filter((d) => b.dayIds.includes(d.id)).map((d) => d.date);
    if (ticked.length) [w.d1, w.d2] = [ticked[0], ticked.length > 1 ? ticked[ticked.length - 1] : ''];
  }

  const travel = shape === 'journey' || shape === 'hire';
  if (travel) {
    const t = ticketTimes(b);
    w.t1 = t.departs ?? '';
    w.t2 = t.arrives ?? '';
    if (w.d1 && !w.d2) w.d2 = w.d1;
  } else {
    const [a = '', z = ''] = clockTimes(line);
    const lone = !z && new RegExp(`(?:→ (?:\\w{3} )?\\d{1,2} ${MONTH} |out )${a}`).test(line);
    if (shape === 'stay' && a && lone) w.t2 = a;
    else [w.t1, w.t2] = [a, shape === 'stay' ? z : ''];
  }

  // What is left of the line once dates, times and nights are taken out.
  const rest = line.split(' · ').map((s) => s.trim())
    .filter((s) => s && !new RegExp(DATES.source).test(s) && !/^\d+ nights?$/.test(s) && !/^(?:(?:arrives|return|out) )?\d\d:\d\d(?: → \d\d:\d\d)?$/.test(s));
  if (shape === 'event') w.p1 = rest.join(' · ');
  else if (travel) {
    const ends = rest.length === 1 ? rest[0].split(/\s*→\s*/) : [];
    [w.p1, w.p2] = b.from || b.to || ends.length !== 2 ? [b.from ?? '', b.to ?? ''] : [ends[0], ends[1]];
  }
  return w;
}

/** Whether the date line is the owner's own wording, not what the app writes for these boxes. */
export const isOwnLine = (shape: Shape, b: Booking, w: When) => b.dateLine !== '' && b.dateLine !== writeLine(shape, w);

/** The trip days a booking shows on. A hire car shows when you pick it up and when you return it. */
export function daysFor(trip: Trip, shape: Shape, w: When): Id[] {
  const ends = [w.d1 || w.d2, w.d2 || w.d1].sort();
  if (!ends[0]) return [];
  return trip.days
    .filter((d) => (shape === 'hire' ? ends.includes(d.date) : d.date >= ends[0] && d.date <= ends[1]))
    .map((d) => d.id);
}

/** What is wrong with the dates, or ''. */
export function whenError(shape: Shape, w: When): string {
  if (!w.d1 || !w.d2) return '';
  const n = daysBetween(w.d1, w.d2);
  if (shape === 'stay') return n < 1 ? 'Check-out must be after check-in.' : '';
  if (shape === 'hire') return n < 0 ? 'The return date is before the pick-up date.' : '';
  if (shape === 'event') return n < 0 ? 'The end date is before the start date.' : '';
  // Crossing the date line, you can land the day before you left.
  return n < -1 ? 'The arrival date is before the departure date.' : '';
}

/** The same booking on another form, after its type changed: the first date and time carry over. */
export function fitShape(from: Shape, to: Shape, w: When): When {
  if (from === to) return w;
  if (to === 'event') return { ...w, d2: '', t2: '' };
  if (to === 'hire') return { ...w, d2: w.d2 || w.d1 };
  if (to === 'journey') return from === 'hire' ? w : { ...w, d2: w.d1, t2: '' };
  return { ...w, d2: w.d1 && isIsoDate(w.d1) && w.d2 <= w.d1 ? addDays(w.d1, 1) : w.d2 };
}

/** Change the first date, taking the second along when it hasn't been set apart from it. */
export function setFirstDate(shape: Shape, w: When, d1: string): When {
  const next = { ...w, d1 };
  if (shape === 'event') return w.d2 === w.d1 ? { ...next, d2: '' } : next;
  if (!isIsoDate(d1)) return next;
  const gap = shape === 'stay' ? 1 : 0;
  const follows = !w.d2 || (!!w.d1 && isIsoDate(w.d1) && w.d2 === addDays(w.d1, gap));
  if (follows || w.d2 < addDays(d1, gap)) next.d2 = addDays(d1, gap);
  return next;
}

/** How many days after leaving a journey ends (1 for overnight); 0 when the same day or not known. */
export function daysLater(trip: Trip, b: Booking): number {
  const { dates } = datesIn(b.dateLine, trip.startDate);
  return dates.length === 2 ? daysBetween(dates[0], dates[1]) : 0;
}

/** The time that counts for a journey on one day: when it leaves, or on a later day when it arrives. */
export function timeOnDay(trip: Trip, b: Booking, dayId: Id): string {
  const { departs = '', arrives = '' } = ticketTimes(b);
  const { dates } = datesIn(b.dateLine, trip.startDate);
  const date = trip.days.find((d) => d.id === dayId)?.date;
  return dates.length === 2 && dates[0] !== dates[1] && date === dates[1] ? arrives : departs;
}
