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
