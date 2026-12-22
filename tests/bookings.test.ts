import { describe, expect, it } from 'vitest';
import { bookingSummary, kindIcon, sortBookings, travelBookings } from '../src/logic/bookings';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';

describe('bookings', () => {
  it('lists only flights and trains for a day in the Plan', () => {
    const t = normalizeTrip(demo);
    expect(travelBookings(t, t.days[0].id).map((b) => b.id)).toEqual(['b-out']);
    // Day 2 has a dinner booking but no travel.
    expect(travelBookings(t, t.days[1].id)).toEqual([]);
  });

  it('sorts by first day, whole-trip bookings last', () => {
    const t = normalizeTrip(demo);
    // Move the last-day flight home to the front of the list; it should sort near the end.
    const home = t.bookings.findIndex((b) => b.id === 'b-home');
    t.bookings.unshift(...t.bookings.splice(home, 1));
    const ids = sortBookings(t).map((b) => b.id);
    expect(ids[0]).toBe('b-out');
    expect(ids[ids.length - 2]).toBe('b-home');
    expect(ids[ids.length - 1]).toBe('b-insure');
  });

  it('counts booked, to book, and missing refs (insurance needs no ref)', () => {
    const t = normalizeTrip(demo);
    expect(bookingSummary(t)).toEqual({ booked: 4, todo: 4, missingRef: 0 });
    t.bookings[0].ref = '';
    t.bookings.find((b) => b.id === 'b-insure')!.status = 'booked';
    expect(bookingSummary(t)).toEqual({ booked: 5, todo: 3, missingRef: 1 });
  });

  it('picks an icon from the kind', () => {
    expect(kindIcon('Flight')).toBe('✈️');
    expect(kindIcon('Limited Express train')).toBe('🚆');
    expect(kindIcon('Ski')).toBe('⛷️');
    expect(kindIcon('Something')).toBe('📌');
  });
});

describe('PDF pages in the ticket viewer', () => {
  it('draws pages sharp for the screen, within memory limits', async () => {
    const { pageScale } = await import('../src/ui/ticketText');
    // A4 page (595 pt wide) on a 390 px phone screen at 3x: 1170 px wide.
    expect(pageScale(595, 390, 3)).toBeCloseTo(1170 / 595);
    // Never more than 3x, nor wider than 2400 px.
    expect(pageScale(100, 2000, 3)).toBe(3);
    expect(pageScale(1200, 2000, 3)).toBe(2);
    // Old screens report a ratio below 1: treat it as 1.
    expect(pageScale(600, 600, 0.5)).toBe(1);
  });
});
