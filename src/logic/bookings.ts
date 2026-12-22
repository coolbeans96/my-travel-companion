import type { Booking, Trip } from '../model/schema';

export const BOOKING_KINDS = ['Flight', 'Train', 'Bus', 'Ferry', 'Car hire', 'Hotel', 'Tour', 'Ticket', 'Restaurant', 'Insurance', 'Entry', 'Other'];

const ICONS: [RegExp, string][] = [
  [/flight|plane|air/i, '✈️'],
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
  missingRef: number;
}

export function bookingSummary(trip: Trip): BookingSummary {
  const booked = trip.bookings.filter((b) => b.status === 'booked');
  return {
    booked: booked.length,
    todo: trip.bookings.length - booked.length,
    missingRef: booked.filter((b) => !b.ref.trim() && !/insur/i.test(b.kind)).length,
  };
}

const TRAVEL = new Set(['✈️', '🚆', '🚌', '⛴️', '🚗']);

/** Flights, trains and other journeys booked on a day, for the Plan tab's highlighted times. */
export function travelBookings(trip: Trip, dayId: string): Booking[] {
  return sortBookings(trip).filter((b) => b.dayIds.includes(dayId) && TRAVEL.has(kindIcon(b.kind || b.title)));
}

/** The Bookings tab's order: pinned first, then the rest; each by date, or as rearranged by hand. */
export function listBookings(trip: Trip): Booking[] {
  const all = trip.bookingsByHand ? trip.bookings : sortBookings(trip);
  return [...all.filter((b) => b.pinned), ...all.filter((b) => !b.pinned)];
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
