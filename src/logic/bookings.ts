import type { Booking, Trip } from '../model/schema';
import { timeOnDay } from './bookingWhen';
import { todayIndex } from './itinerary';

export const BOOKING_KINDS = ['Flight', 'Train', 'Bus', 'Ferry', 'Car hire', 'Hotel', 'Tour', 'Ticket', 'Restaurant', 'Insurance', 'Entry', 'Other'];

const ICONS: [RegExp, string][] = [
  [/flight|plane|air(?!bnb)/i, '✈️'],
  [/train|rail|shinkansen|metro|subway/i, '🚆'],
  [/bus|coach|shuttle/i, '🚌'],
  [/ferry|boat|cruise/i, '⛴️'],
  [/car|taxi|transfer/i, '🚗'],
  [/hotel|stay|hostel|apartment|airbnb|ryokan|room/i, '🏨'],
  [/ski|snow|lift/i, '⛷️'],
  [/restaurant|dinner|lunch|food|meal|table/i, '🍽️'],
  [/insur/i, '🛡️'],
  [/entry|visa|immigration|passport|customs/i, '🛂'],
  [/tour|ticket|museum|show|event|park/i, '🎟️'],
];

export function kindIcon(kind: string): string {
  return ICONS.find(([re]) => re.test(kind))?.[1] ?? '📌';
}

/** In trip order: by the first day each booking covers; whole-trip ones last. */
export function sortBookings(trip: Trip): Booking[] {
  const pos = new Map(trip.days.map((d, i) => [d.id, i]));
  const first = (b: Booking) => Math.min(...b.dayIds.map((id) => pos.get(id) ?? Infinity), Infinity);
  return trip.bookings
    .map((b, i) => ({ b, i, f: first(b) }))
    .sort((x, y) => x.f - y.f || x.i - y.i)
    .map((x) => x.b);
}

export interface BookingSummary {
  booked: number;
  todo: number;
  buy: number;
  missingRef: number;
}

export function bookingSummary(trip: Trip): BookingSummary {
  const booked = trip.bookings.filter((b) => b.status === 'booked');
  return {
    booked: booked.length,
    todo: trip.bookings.filter((b) => b.status === 'todo').length,
    buy: trip.bookings.filter((b) => b.status === 'buy').length,
    missingRef: booked.filter((b) => !b.ref.trim() && !/insur/i.test(b.kind)).length,
  };
}

const TRAVEL = new Set(['✈️', '🚆', '🚌', '⛴️', '🚗']);

/** Flights, trains, buses, ferries and transfers: the bookings with departure and arrival times. */
export const isTravel = (b: Pick<Booking, 'kind' | 'title'>) => TRAVEL.has(kindIcon(b.kind || b.title));

/** Flights, trains and other journeys booked on a day, for the Plan tab's highlighted times. */
export function travelBookings(trip: Trip, dayId: string): Booking[] {
  return sortBookings(trip).filter((b) => b.dayIds.includes(dayId) && isTravel(b))
    .sort((a, b) => timeOnDay(trip, a, dayId).localeCompare(timeOnDay(trip, b, dayId)));
}

/** The Bookings tab's order: pinned first, then the rest; each by date, or as rearranged by hand. */
export function listBookings(trip: Trip): Booking[] {
  const all = trip.bookingsByHand ? trip.bookings : sortBookings(trip);
  return [...all.filter((b) => b.pinned), ...all.filter((b) => !b.pinned)];
}

/**
 * During the trip, the bookings that are over: booked, and their last day has
 * passed. Pinned, whole-trip and never-booked ones don't count. Before and
 * after the trip there are none.
 */
export function finishedBookings(trip: Trip, today?: string): Booking[] {
  const now = todayIndex(trip, today);
  if (now < 0) return [];
  const pos = new Map(trip.days.map((d, i) => [d.id, i]));
  const last = (b: Booking) => Math.max(...b.dayIds.map((id) => pos.get(id) ?? -1), -1);
  return listBookings(trip).filter((b) => b.status === 'booked' && !b.pinned && last(b) >= 0 && last(b) < now);
}

/**
 * Move a booking one place up (-1) or down (+1) within its group (pinned or
 * not), on a trip being edited. From then on the list keeps this order.
 */
export function moveBooking(t: Trip, id: string, dir: -1 | 1): void {
  const order = listBookings(t);
  const i = order.findIndex((b) => b.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length || !order[i].pinned !== !order[j].pinned) return;
  [order[i], order[j]] = [order[j], order[i]];
  t.bookings = order;
  t.bookingsByHand = true;
}

/** Pin or unpin a booking on a trip being edited. */
export function pinBooking(t: Trip, id: string, on: boolean): void {
  const b = t.bookings.find((x) => x.id === id);
  if (!b) return;
  if (on) b.pinned = true;
  else delete b.pinned;
}

/** Clock times in a line of text, e.g. "Fri 1 Jan · 08:05 → 10:40" gives ["08:05", "10:40"]. */
export function clockTimes(text: string): string[] {
  return [...text.matchAll(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g)].map((m) => m[1].padStart(2, '0') + ':' + m[2]);
}

/**
 * A journey's departure and arrival: the times typed in the booking, or else
 * the first two times in its top line (or its details).
 */
export function ticketTimes(b: Booking): { departs?: string; arrives?: string } {
  const found = clockTimes(b.dateLine);
  const seen = found.length ? found : clockTimes(b.details);
  // An arrival time on its own is not a departure.
  if (!b.departs && b.arrives && seen.length === 1 && seen[0] === b.arrives) return { departs: undefined, arrives: b.arrives };
  return { departs: b.departs ?? seen[0], arrives: b.arrives ?? (b.departs ? undefined : seen[1]) };
}

/** Minutes after midnight for a time like "07:30" or "~7:30", or null. */
export function clockMinutes(t: string): number | null {
  const [m] = clockTimes(t);
  return m ? Number(m.slice(0, 2)) * 60 + Number(m.slice(3)) : null;
}
