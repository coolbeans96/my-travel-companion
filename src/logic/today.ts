import type { Booking, Stop, Trip } from '../model/schema';
import { daysBetween, localToday } from '../model/util';
import { dayViews, type DayView } from './dayswap';

/*
 * What the Today screen shows: where the trip stands, which stop is now
 * and which is next. Pure functions so they can be tested at any "now".
 */

/**
 * Minutes after midnight from a stop's time text, or null when it has none.
 * Reads "09:30", "9.30", "9am", "9:30 pm", "~10:00", "14:00–16:00" (start),
 * "noon". Text like "Morning" or "After lunch" has no time.
 */
export function parseTime(text: string): number | null {
  const s = text.trim().toLowerCase();
  if (/^(noon|midday)\b/.test(s)) return 12 * 60;
  const m = /(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/.exec(s);
  if (!m) return null;
  let h = +m[1];
  const min = m[2] ? +m[2] : 0;
  const ap = m[3]?.[0];
  // A bare number with no minutes and no am/pm ("2 hours", "Day 3") isn't a time.
  if (!m[2] && !ap) return null;
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export type Phase =
  | { kind: 'before'; daysToGo: number }
  | { kind: 'during'; view: DayView; tomorrow: DayView | null }
  | { kind: 'after' };

export function tripPhase(trip: Trip, today = localToday()): Phase {
  if (!trip.days.length || today < trip.startDate) return { kind: 'before', daysToGo: daysBetween(today, trip.startDate) };
  if (today > trip.endDate) return { kind: 'after' };
  const views = dayViews(trip);
  const i = views.findIndex((v) => v.date === today);
  if (i < 0) return { kind: 'after' };
  return { kind: 'during', view: views[i], tomorrow: views[i + 1] ?? null };
}

export interface Progress {
  /** Index of the stop you should be at now, or -1 before the first timed stop. */
  current: number;
  /** Index of the next stop, or -1 when the day's plan is done. */
  next: number;
  /** Minutes until the next stop starts, when it has a time. */
  minutesUntil: number | null;
}

/**
 * Where you are in the day. A stop counts as "now" from its time until the
 * next timed stop. Stops without times just follow the one before them.
 * Ticking a stop off moves you past it, even ahead of its time, and ticked
 * stops are never "next".
 */
export function dayProgress(stops: Stop[], nowMin: number): Progress {
  if (!stops.length) return { current: -1, next: -1, minutesUntil: null };
  const times = stops.map((s) => parseTime(s.time));
  let current = -1;
  times.forEach((t, i) => {
    if (t !== null && t <= nowMin) current = i;
  });
  stops.forEach((s, i) => {
    if (s.done && i > current) current = i;
  });
  let next = current + 1;
  while (next < stops.length && stops[next].done) next++;
  if (next >= stops.length) next = -1;
  const t = next >= 0 ? times[next] : null;
  return { current, next, minutesUntil: t !== null && t >= nowMin ? t - nowMin : null };
}

/** The day is finished once nothing is next and the stop you're at is ticked off. */
export const planDone = (stops: Stop[], p: Progress): boolean => p.next < 0 && !!stops[p.current]?.done;

/** "in 5 min", "in 1 h 20 min", "now". */
export function fmtUntil(min: number): string {
  if (min <= 0) return 'now';
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `in ${h} h${m ? ` ${m} min` : ''}`;
}

/** Bookings on a date (bookings stay with their dates when plans are swapped). */
export function bookingsOn(trip: Trip, slot: number): Booking[] {
  const id = trip.days[slot]?.id;
  return id ? trip.bookings.filter((b) => b.dayIds.includes(id)) : [];
}

/** Bookings still to make, soonest first; ones with no day last. */
export function stillToBook(trip: Trip): Booking[] {
  const pos = (b: Booking) => {
    const i = Math.min(...b.dayIds.map((id) => trip.days.findIndex((d) => d.id === id)).filter((x) => x >= 0));
    return Number.isFinite(i) ? i : 1e9;
  };
  return trip.bookings.filter((b) => b.status === 'todo').sort((a, b) => pos(a) - pos(b));
}

const DURATION = /(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?\s*(hours?|hrs?|h|minutes?|mins?|m)\b/g;

/**
 * Minutes from a travel duration: "about 10 min", "1 h 20 min", "1.5 hours",
 * "45 mins", "2h". A range ("10–15 min") gives the longer end, so "leave by"
 * errs on the early side. Null when there's no duration in the text, or when
 * it gives several options ("1 h by train, 74–120 min by bus"): there's no
 * single answer then.
 */
export function parseDuration(text: string): number | null {
  const s = text.toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  const parts = [...s.matchAll(DURATION)].map((m) => {
    const hours = m[3][0] === 'h';
    const v = +(m[2] ?? m[1]);
    return { min: hours ? Math.round(v * 60) : v, hours, start: m.index, end: m.index + m[0].length };
  });
  const totals: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const q = parts[i + 1];
    // "1 h 20 min" (or "1 hour and 20 minutes") is one duration.
    if (p.hours && q && !q.hours && /^\s*(?:and\s*)?$/.test(s.slice(p.end, q.start))) {
      totals.push(p.min + q.min);
      i++;
    } else totals.push(p.min);
  }
  return totals.length === 1 && totals[0] > 0 ? totals[0] : null;
}

/** "09:05" from minutes after midnight (wraps past midnight). */
/** Travel time for display: "about 10 min" → "~10 min" (also approx./around/roughly). */
export function fmtDur(text: string): string {
  return text.replace(/\b(?:about|approx\.?|approximately|around|roughly|ca\.)\s*/gi, '~').replace(/~\s+/g, '~').trim();
}

export function fmtClock(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** When to set off for a stop, given its time and how long the trip there takes. */
export function leaveBy(stopTime: string, duration: string): number | null {
  const t = parseTime(stopTime);
  const d = parseDuration(duration);
  return t !== null && d !== null ? t - d : null;
}

const FLIGHT = /\b(?:flight|flights|fly|flying|plane)\b/i;
const CLOCK = /\d{1,2}[:.]\d{2}/g;

/**
 * "Leave by" for the leg from one stop to the next, or null when there's no
 * single clear answer: flights (the ticket's departure time is what counts),
 * a next stop with a time range ("17:00–18:30"), a duration with several
 * options, or a time earlier than the stop you'd be leaving from.
 */
export function legLeaveBy(mode: string, duration: string, toTime: string, fromTime = ''): number | null {
  if (FLIGHT.test(mode)) return null;
  if ((toTime.match(CLOCK) ?? []).length > 1) return null;
  const t = leaveBy(toTime, duration);
  if (t === null) return null;
  const from = parseTime(fromTime);
  return from !== null && t < from ? null : t;
}

const TIME_TOKEN = /(\d{1,2})(?:([:.h])(\d{2}))?(\s*)(am|pm|a\.m\.|p\.m\.)?/gi;

/**
 * Move every time in a stop's time text by `delta` minutes, keeping the rest
 * of the text ("~10:00" → "~10:30", "14:00–16:00" → "14:30–16:30"). Text
 * with no time is left alone. Times come back as 24-hour HH:MM.
 */
export function shiftTimeText(text: string, delta: number): string {
  if (parseTime(text) === null) return text;
  return text.replace(TIME_TOKEN, (all: string, _h: string, sep?: string, _mm?: string, _sp?: string, ap?: string) => {
    if (!sep && !ap) return all;
    const t = parseTime(all);
    return t === null ? all : fmtClock(t + delta);
  });
}

export const nowMinutes =(d = new Date()) => d.getHours() * 60 + d.getMinutes();
