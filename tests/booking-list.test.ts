import { describe, expect, it } from 'vitest';
import { bookingSummary, guessedDeparture, hasHandOrder, listBookings, missingRefs, moveBooking, pinBooking, seatLabel, sortBookings, ticketTimes } from '../src/logic/bookings';
import { tripToText } from '../src/logic/textCopy';
import { normalizeTrip } from '../src/model/validate';
import type { Booking, Trip } from '../src/model/schema';
import demo from '../src/model/demo-trip.json';

const mk = (id: string, b: Partial<Booking>): Booking => ({
  id, kind: '', title: id, dateLine: '', dayIds: [], status: 'booked', ref: '', details: '', seat: '', notes: '', mapQuery: '', attachmentIds: [], geo: null, ...b,
});
const trip = (bookings: Booking[]): Trip => ({ ...normalizeTrip(demo), bookings });
const ids = (list: Booking[]) => list.map((b) => b.id);

describe('sorting the Bookings list', () => {
  const list = () => trip([
    mk('whole', { kind: 'Insurance' }),
    mk('dinner', { kind: 'Restaurant', dateLine: 'Fri 14 May · 20:30 · Alfama', dayIds: ['d3'] }),
    mk('untimed', { kind: 'Tour', dateLine: 'Fri 14 May', dayIds: ['d3'] }),
    mk('visit', { kind: 'Ticket', dateLine: 'Fri 14 May · 10:00 · Belém', dayIds: ['d3'] }),
    mk('train', { kind: 'Train', dateLine: 'Fri 14 May', departs: '08:09', dayIds: ['d3'] }),
    mk('hotel', { kind: 'Hotel', dateLine: 'Wed 12 May → Sat 15 May · out 11:00 · 3 nights', dayIds: ['d1', 'd2', 'd3', 'd4'] }),
    mk('flight', { kind: 'Flight', dateLine: 'Wed 12 May · 08:30 → 11:40', dayIds: ['d1'] }),
  ]);

  it('follows the time within a day: no time last in its day, whole-trip ones at the end', () => {
    // A hotel's check-out time is not when it starts.
    expect(ids(sortBookings(list()))).toEqual(['flight', 'hotel', 'train', 'visit', 'dinner', 'untimed', 'whole']);
  });

  it('puts an overnight journey by the time it leaves', () => {
    const t = trip([
      mk('late', { kind: 'Flight', dateLine: 'Thu 13 May 23:55 → Fri 14 May 06:40', dayIds: ['d2', 'd3'] }),
      mk('noon', { kind: 'Tour', dateLine: 'Thu 13 May · 12:00', dayIds: ['d2'] }),
    ]);
    expect(ids(sortBookings(t))).toEqual(['noon', 'late']);
  });

  it('groups by type, each group by date, typed-in types beside the type they look like', () => {
    const t = list();
    t.bookings.push(mk('supper', { kind: 'Dinner', dateLine: 'Thu 13 May · 19:00', dayIds: ['d2'] }), mk('ski', { kind: 'Ski', dayIds: ['d1'] }));
    expect(ids(listBookings(t, 'type'))).toEqual(['flight', 'train', 'hotel', 'untimed', 'visit', 'supper', 'dinner', 'whole', 'ski']);
  });

  it('by date is available again after rearranging, without touching the group’s order', () => {
    const t = list();
    expect(hasHandOrder(t)).toBe(false);
    moveBooking(t, 'hotel', -1);
    expect(hasHandOrder(t)).toBe(true);
    const saved = JSON.stringify(t);
    const mine = ids(listBookings(t, 'mine'));
    expect(mine.slice(0, 2)).toEqual(['hotel', 'flight']);
    expect(ids(listBookings(t, 'date')).slice(0, 2)).toEqual(['flight', 'hotel']);
    listBookings(t, 'type');
    expect(JSON.stringify(t)).toBe(saved);
    // Nothing chosen on this phone: a rearranged list stays as it was arranged.
    expect(ids(listBookings(t))).toEqual(mine);
    // "My order" on a trip never rearranged is just the date order.
    expect(ids(listBookings(list(), 'mine'))).toEqual(ids(listBookings(list(), 'date')));
  });

  it('keeps pinned bookings on top in every order', () => {
    const t = list();
    pinBooking(t, 'whole', true);
    for (const s of ['date', 'type', 'mine'] as const) expect(listBookings(t, s)[0].id).toBe('whole');
  });
});

describe('booked without a reference', () => {
  it('lists them, leaves out insurance, and leaves out the ones dismissed', () => {
    const t = trip([mk('a', { kind: 'Tour' }), mk('b', { kind: 'Train' }), mk('c', { kind: 'Insurance' }), mk('d', { kind: 'Tour', status: 'todo' }), mk('e', { kind: 'Tour', ref: 'X1' })]);
    expect(ids(missingRefs(t))).toEqual(['a', 'b']);
    expect(bookingSummary(t).missingRef).toBe(2);
    expect(ids(missingRefs(t, ['a', 'b']))).toEqual([]);
    // Only a different one brings the message back.
    t.bookings.push(mk('f', { kind: 'Ticket' }));
    expect(ids(missingRefs(t, ['a', 'b']))).toEqual(['f']);
  });
});

describe('the seat box', () => {
  it('fits the type', () => {
    expect(seatLabel('Flight')).toBe('Terminal, gate and seat');
    for (const k of ['Train', 'Bus', 'Ferry', 'Tour', 'Ticket']) expect(seatLabel(k)).toBe('Seat');
    expect(seatLabel('Hotel')).toBe('Room');
    for (const k of ['Car hire', 'Restaurant', 'Insurance', 'Entry', 'Other', '', '  ']) expect(seatLabel(k)).toBe('');
  });

  it('uses the same words when the trip is copied as text', () => {
    const text = tripToText(trip([mk('h', { kind: 'Hotel', seat: '304' }), mk('r', { kind: 'Restaurant', seat: 'Terrace' })]));
    expect(text).toContain('Room: 304');
    expect(text).toContain('Seat, room or terminal: Terrace');
  });
});

describe('a time in Notes', () => {
  it('is told when it would show as the departure', () => {
    expect(guessedDeparture('Sat 15 May', 'Be at the station by 7:30', '')).toBe('07:30');
    expect(guessedDeparture('Sat 15 May · 08:09', 'Be there 07:30', '')).toBe('');
    expect(guessedDeparture('Sat 15 May', 'Window seat', '')).toBe('');
    expect(guessedDeparture('Sat 15 May', 'Lands 10:58', '10:58')).toBe('');
  });

  it('never comes from the old second notes box, and old bookings keep their time', () => {
    expect(ticketTimes(mk('x', { kind: 'Train', notes: 'Be there 07:30' })).departs).toBeUndefined();
    expect(ticketTimes(mk('x', { kind: 'Train', details: '08:09 → 10:58' }))).toEqual({ departs: '08:09', arrives: '10:58' });
  });
});
