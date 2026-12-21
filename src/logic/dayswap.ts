import type { Day, Trip } from '../model/schema';

/**
 * Day swap. Dates stay where they are; the plans (stops, tips, links)
 * move between them. Bookings stay on their dates.
 */
export interface DayView {
  /** 0-based position, i.e. which date. */
  slot: number;
  date: string;
  /** The day whose plan is shown on this date. */
  content: Day;
  /** 1-based day number the plan came from, when moved. */
  movedFrom: number | null;
}

export function currentOrder(trip: Trip): string[] {
  const ids = trip.days.map((d) => d.id);
  const o = trip.planOrder;
  const valid = o.length === ids.length && new Set(o).size === ids.length && o.every((x) => ids.includes(x));
  return valid ? o : ids;
}

export function isSwapped(trip: Trip): boolean {
  return currentOrder(trip).some((id, i) => id !== trip.days[i].id);
}

export function dayViews(trip: Trip): DayView[] {
  const byId = new Map(trip.days.map((d, i) => [d.id, { d, i }]));
  return currentOrder(trip).map((id, slot) => {
    const src = byId.get(id)!;
    return { slot, date: trip.days[slot].date, content: src.d, movedFrom: src.i === slot ? null : src.i + 1 };
  });
}

/** Swap the plans shown on two dates (0-based slots). */
export function swapDays(trip: Trip, a: number, b: number): Trip {
  const n = trip.days.length;
  if (a === b || a < 0 || b < 0 || a >= n || b >= n) return trip;
  const order = currentOrder(trip).slice();
  [order[a], order[b]] = [order[b], order[a]];
  const identity = order.every((id, i) => id === trip.days[i].id);
  return { ...trip, planOrder: identity ? [] : order };
}

export function resetDays(trip: Trip): Trip {
  return { ...trip, planOrder: [] };
}
