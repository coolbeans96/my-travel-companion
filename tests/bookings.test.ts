import { describe, expect, it } from 'vitest';
import { bookingSummary, kindIcon, sortBookings } from '../src/logic/bookings';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';

describe('bookings', () => {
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
