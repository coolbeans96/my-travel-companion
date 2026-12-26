import { describe, expect, it } from 'vitest';
import { bookingSummary, clockTimes, finishedBookings, kindIcon, listBookings, moveBooking, pinBooking, sortBookings, ticketTimes, travelBookings } from '../src/logic/bookings';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';

describe('bookings', () => {
  it('finds departure and arrival times', () => {
    expect(clockTimes('Fri 1 Jan · 8:05 → 10:40 · gate 12')).toEqual(['08:05', '10:40']);
    expect(clockTimes('Room 1203, 2 nights')).toEqual([]);
    const t = normalizeTrip(demo);
    const b = { ...t.bookings[0], departs: undefined, arrives: undefined, dateLine: 'Mon 4 Jan · 13:55 → 15:45' };
    expect(ticketTimes(b)).toEqual({ departs: '13:55', arrives: '15:45' });
    // Typed times win over the top line.
    expect(ticketTimes({ ...b, departs: '14:05' })).toEqual({ departs: '14:05', arrives: undefined });
  });

  it('keeps journey fields only when they are filled in and valid', () => {
    const raw = JSON.parse(JSON.stringify(demo));
    Object.assign(raw.bookings[0], { departs: '7:5', from: '  ', arrives: '9:30', to: 'Nara' });
    const b = normalizeTrip(raw).bookings[0];
    expect(b.departs).toBeUndefined();
    expect('from' in b).toBe(false);
    expect(b.arrives).toBe('09:30');
    expect(b.to).toBe('Nara');
  });

  it('puts pinned bookings first and keeps an order set by hand', () => {
    const t = normalizeTrip(demo);
    pinBooking(t, 'b-insure', true);
    expect(listBookings(t)[0].id).toBe('b-insure');
    const second = listBookings(t)[2].id;
    moveBooking(t, second, -1);
    expect(listBookings(t)[1].id).toBe(second);
    expect(t.bookingsByHand).toBe(true);
    // A pinned booking can't be moved down among the unpinned ones.
    moveBooking(t, 'b-insure', 1);
    expect(listBookings(t)[0].id).toBe('b-insure');
    // Both survive a save and reload; unpinning leaves the field out.
    const again = normalizeTrip(JSON.parse(JSON.stringify(t)));
    expect(listBookings(again).map((b) => b.id)).toEqual(listBookings(t).map((b) => b.id));
    pinBooking(t, 'b-insure', false);
    expect('pinned' in t.bookings.find((b) => b.id === 'b-insure')!).toBe(false);
  });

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
    expect(bookingSummary(t)).toEqual({ booked: 4, todo: 4, buy: 0, missingRef: 0 });
    t.bookings[0].ref = '';
    t.bookings.find((b) => b.id === 'b-insure')!.status = 'booked';
    expect(bookingSummary(t)).toEqual({ booked: 5, todo: 3, buy: 0, missingRef: 1 });
    // To buy on the day is counted apart, and survives a save and reload.
    t.bookings.find((b) => b.status === 'todo')!.status = 'buy';
    expect(bookingSummary(normalizeTrip(JSON.parse(JSON.stringify(t))))).toEqual({ booked: 5, todo: 2, buy: 1, missingRef: 1 });
  });

  it('finds the finished ones during the trip: booked, dated, last day gone, not pinned', () => {
    const t = normalizeTrip(demo);
    const ids = (date: string) => finishedBookings(t, date).map((b) => b.id);
    expect(ids('2027-05-11')).toEqual([]);
    expect(ids('2027-05-12')).toEqual([]);
    expect(ids('2027-05-13')).toEqual(['b-out']);
    // The hotel counts until its last day; tickets never booked stay in view.
    expect(ids('2027-05-15')).toEqual(['b-out']);
    expect(ids('2027-05-16')).toEqual(['b-out', 'b-hotel-lis']);
    // After the trip the list is whole again.
    expect(ids('2027-05-17')).toEqual([]);
    pinBooking(t, 'b-out', true);
    expect(ids('2027-05-13')).toEqual([]);
    // Days no longer in the trip don't count as past.
    t.bookings.find((b) => b.id === 'b-hotel-lis')!.dayIds = ['gone'];
    expect(ids('2027-05-16')).toEqual([]);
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
