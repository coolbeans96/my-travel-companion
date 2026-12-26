import type { Booking, Day, Leg, Stop, Trip } from '../model/schema';
import { newId } from '../model/util';
import { coordsFromText } from './places';
import { currentOrder, type DayView } from './dayswap';
import { stopTarget } from './itinerary';
import { parseTime, shiftTimeText } from './today';

/*
 * Quick edits to one day's stops, used from the day page and Today.
 * Leg i always connects stop i to stop i+1, so legs travel with the stop
 * they leave from, as in the full day editor.
 */

export const blankLeg = (): Leg => ({ mode: '', duration: '', how: [], travelMode: '', choice: '', shortlist: [] });

function rows(day: Day) {
  return day.stops.map((s, i) => ({ s, leg: day.legs[i] ?? blankLeg() }));
}
function fromRows(day: Day, rs: { s: Stop; leg: Leg }[]): Day {
  return { ...day, stops: rs.map((r) => r.s), legs: rs.slice(0, -1).map((r) => r.leg) };
}

export type StopPatch = Partial<Pick<Stop, 'time' | 'name' | 'mapQuery' | 'notes' | 'geo'>>;

/** Apply edits to one stop. A new pasted link with a location pins it, else a pin given with the edit; a changed name gets looked up again. */
export function updateStop(day: Day, stopId: string, patch: StopPatch): Day {
  return {
    ...day,
    stops: day.stops.map((s) => {
      if (s.id !== stopId) return s;
      const next = { ...s, ...patch };
      next.name = next.name.trim() || s.name;
      next.mapQuery = next.mapQuery.trim();
      const c = coordsFromText(next.mapQuery);
      if (c) next.geo = { ...c, query: next.mapQuery, manual: true };
      else if (patch.geo === undefined && coordsFromText(s.mapQuery)) next.geo = null; // the link that placed it was removed
      return next;
    }),
  };
}

const HOTEL = /hotel|stay|apartment|hostel|ryokan|lodging|accommodation|airbnb/i;
const same = (a: string, b: string) => !!a.trim() && a.trim().toLowerCase() === b.trim().toLowerCase();

/** A stop for a hotel by name, with its map link and pin taken from its booking, saved place or another stop. */
export function hotelStop(trip: Trip, name: string): Stop {
  const b = trip.bookings.find((x) => HOTEL.test(x.kind) && same(x.title, name));
  const p = trip.places.find((x) => same(x.name, name) && x.lat !== null);
  const s = trip.days.flatMap((d) => d.stops).find((x) => same(x.name, name) && x.geo);
  const geo = b?.geo ?? (p && p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng, query: name, manual: true } : null) ?? s?.geo ?? null;
  return { id: newId('s'), time: '', name: name.trim(), mapQuery: b?.mapQuery ?? p?.url ?? s?.mapQuery ?? '', notes: '', geo };
}

/**
 * Where a day starts and ends by default: last night's hotel (only once
 * you've checked in, so not on the first day) and tonight's.
 */
export function dayEnds(trip: Trip, dayId: string, stay?: string): { start: string; end: string } {
  // Follow the order the plans are shown in, so swapped days use the plan shown the day before.
  const order = currentOrder(trip);
  const i = order.indexOf(dayId);
  const byId = (id: string | undefined) => trip.days.find((d) => d.id === id);
  return { start: i > 0 ? (byId(order[i - 1])?.stay ?? '').trim() : '', end: (stay ?? byId(dayId)?.stay ?? '').trim() };
}

/** True when the day's last stop is tonight's hotel, so new stops go before it. */
export function endsAtHotel(stops: Pick<Stop, 'name'>[], stay: string): boolean {
  return stops.length > 1 && same(stops[stops.length - 1].name, stay);
}

export function addStop(day: Day, stop: Stop): Day {
  const c = coordsFromText(stop.mapQuery);
  // A link with a location pins it; otherwise keep a pin given with the stop (e.g. from a saved place).
  const s = { ...stop, name: stop.name.trim(), mapQuery: stop.mapQuery.trim(), geo: c ? { ...c, query: stop.mapQuery.trim(), manual: true } : stop.geo };
  return fromRows(day, [...rows(day), { s, leg: blankLeg() }]);
}

/** Tick a stop off on the day, or untick it. */
export function setStopDone(day: Day, stopId: string, done: boolean): Day {
  return {
    ...day,
    stops: day.stops.map((s) => {
      if (s.id !== stopId) return s;
      const { done: _old, ...rest } = s;
      return done ? { ...rest, done: true } : rest;
    }),
  };
}

/** Take a stop out. The new gap it leaves starts blank: neither old journey fits it. */
export function removeStop(day: Day, stopId: string): Day {
  const stops = day.stops.filter((s) => s.id !== stopId);
  return { ...day, stops, legs: relink(stops.map((s) => s.id), day.stops.map((s) => s.id), day.legs, blankLeg) };
}

/**
 * Put the stops in a new order. Travel info stays with a gap only when the
 * same two stops are still next to each other; new gaps start blank.
 */
export function relink<L>(order: string[], oldOrder: string[], oldLegs: L[], blank: () => L): L[] {
  const byPair = new Map<string, L>();
  oldOrder.forEach((id, i) => {
    if (i < oldOrder.length - 1 && oldLegs[i] !== undefined) byPair.set(id + '>' + oldOrder[i + 1], oldLegs[i]);
  });
  return order.slice(0, -1).map((id, i) => byPair.get(id + '>' + order[i + 1]) ?? blank());
}

/** Move a stop to position `to` (0-based). */
export function reorderStop(day: Day, stopId: string, to: number): Day {
  const from = day.stops.findIndex((s) => s.id === stopId);
  if (from < 0) return day;
  const stops = day.stops.slice();
  const [s] = stops.splice(from, 1);
  stops.splice(Math.max(0, Math.min(to, stops.length)), 0, s);
  const legs = relink(stops.map((x) => x.id), day.stops.map((x) => x.id), day.legs, blankLeg);
  return { ...day, stops, legs };
}

/** Sort stops by time (stops without a clock time keep their place relative to the one before). */
export function sortOrderByTime<T>(items: T[], timeOf: (t: T) => string): T[] {
  let last = -1;
  const keyed = items.map((it, i) => {
    const t = parseTime(timeOf(it));
    if (t !== null) last = t;
    return { it, k: t ?? last, i };
  });
  return keyed.sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.it);
}

/**
 * Minutes to move a day's times so its second timed stop is `lead` minutes
 * from now, without pushing any stop before 00:00 or after 23:59.
 * Used to make the demo's Day 1 "live" whenever you try it.
 */
export function fitDayToNow(day: Day, nowMin: number, lead = 20): number {
  const times = day.stops.map((s) => parseTime(s.time)).filter((t): t is number => t !== null);
  if (!times.length) return 0;
  const first = Math.min(...times), last = Math.max(...times);
  const target = times.length > 1 ? times[1] : times[0];
  const want = nowMin + lead - target;
  return Math.max(-first, Math.min(1439 - last, want));
}

/** Shift the times of stops from `fromIndex` onwards ("running late"). */
export function shiftStops(day: Day, fromIndex: number, delta: number): Day {
  return { ...day, stops: day.stops.map((s, i) => (i >= fromIndex ? { ...s, time: shiftTimeText(s.time, delta) } : s)) };
}

/** True when moving those times would push one past midnight (either way), where it would read as another part of today. */
export function crossesMidnight(stops: Stop[], fromIndex: number, delta: number): boolean {
  return stops.slice(fromIndex).some((s) => {
    const t = parseTime(s.time);
    return t !== null && (t + delta < 0 || t + delta >= 1440);
  });
}

/** One stop's time before and after a move, to undo it later. */
export interface TimeMove { id: string; was: string; now: string }

export function timeMoves(before: Day, after: Day): TimeMove[] {
  return before.stops.flatMap((s) => {
    const now = after.stops.find((x) => x.id === s.id)?.time;
    return now === undefined || now === s.time ? [] : [{ id: s.id, was: s.time, now }];
  });
}

/** Put moved times back exactly as they were, except any changed again since. */
export function undoMoves(day: Day, moves: TimeMove[]): Day {
  return {
    ...day,
    stops: day.stops.map((s) => {
      const m = moves.find((x) => x.id === s.id && x.now === s.time);
      return m ? { ...s, time: m.was } : s;
    }),
  };
}

/**
 * Tonight's stay and what to give Google for directions, or null when the
 * day has no stay. The plan may call the hotel something other than its
 * booking does ("Hotel near the station"), so without a booking by that name
 * it's the hotel booked for tonight: not one you check out of today.
 */
export function tonightStay(trip: Trip, view: DayView): { name: string; target: string } | null {
  const stay = view.content.stay.trim();
  if (!stay) return null;
  const starts = (b: Booking) => trip.days.findIndex((d) => b.dayIds.includes(d.id));
  const covers = (b: Booking, slot: number) => !!trip.days[slot] && b.dayIds.includes(trip.days[slot].id);
  const hotels = trip.bookings.filter((b) => HOTEL.test(b.kind));
  const booked = hotels.find((b) => same(b.title, stay))
    ?? hotels
      .filter((b) => covers(b, view.slot) && (starts(b) === view.slot || covers(b, view.slot + 1)))
      .sort((a, b) => starts(b) - starts(a))[0];
  const name = booked?.title.trim() || stay;
  const s = hotelStop(trip, name);
  const searchable = !!s.geo || (!!s.mapQuery && !/^https?:/i.test(s.mapQuery));
  return { name, target: searchable ? stopTarget(s) : [name, view.content.base.trim()].filter(Boolean).join(', ') };
}

/** Whether a stop is tonight's stay: by name (the booking's or the plan's), or within about 100 m of it on the map. */
export function isTonightStay(stop: Stop, stay: { name: string; target: string }, planName: string): boolean {
  if (same(stop.name, stay.name) || same(stop.name, planName)) return true;
  const at = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(stay.target);
  if (!at || !stop.geo) return false;
  const north = (stop.geo.lat - +at[1]) * 111_000;
  const east = (stop.geo.lng - +at[2]) * 111_000 * Math.cos((+at[1] * Math.PI) / 180);
  return Math.hypot(north, east) < 100;
}
