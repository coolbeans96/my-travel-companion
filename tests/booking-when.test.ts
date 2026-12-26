import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { moveTrip, resizeDays, shiftDateText } from '../src/model/factory';
import type { Booking, Trip } from '../src/model/schema';
import { addDays } from '../src/model/util';
import { ticketTimes, travelBookings } from '../src/logic/bookings';
import { daysFor, isOwnLine, NO_WHEN, readWhen, shapeOf, timeOnDay, writeLine, type Shape, type When } from '../src/logic/bookingWhen';

// The demo trip runs from 12 to 16 May 2027.
const trip = moveTrip(structuredClone(demo) as unknown as Trip, '2027-05-12');
const when = (w: Partial<When>): When => ({ ...NO_WHEN, ...w });
const booking = (b: Partial<Booking>): Booking => ({
  id: 'b1', kind: '', title: 'X', dateLine: '', dayIds: [], status: 'booked', ref: '', details: '', seat: '', notes: '', mapQuery: '', attachmentIds: [], geo: null, ...b,
});
const nums = (ids: string[], t = trip) => ids.map((id) => t.days.findIndex((d) => d.id === id) + 1);

describe('which form a booking gets', () => {
  it('goes by the type, or by the name when there is no type', () => {
    const s = (kind: string, title = 'X') => shapeOf({ kind, title });
    for (const k of ['Flight', 'Train', 'Bus', 'Ferry', 'Taxi', 'Airport transfer', 'Night bus']) expect(s(k), k).toBe('journey');
    for (const k of ['Hotel', 'Hostel', 'Apartment', 'Guesthouse stay', 'Airbnb']) expect(s(k), k).toBe('stay');
    for (const k of ['Car hire', 'Rental car']) expect(s(k), k).toBe('hire');
    for (const k of ['Tour', 'Ticket', 'Restaurant', 'Insurance', 'Entry', 'Other', 'Ski pass', 'Something']) expect(s(k), k).toBe('event');
    expect(s('', 'Flight to Lisbon')).toBe('journey');
  });
});

describe('the line the app writes', () => {
  const line = (s: Shape, w: Partial<When>) => writeLine(s, when(w));
  it('journeys, also overnight', () => {
    expect(line('journey', { d1: '2027-05-13', t1: '23:55', p1: 'Lisbon', d2: '2027-05-14', t2: '06:40', p2: 'Porto' })).toBe('Thu 13 May 23:55 → Fri 14 May 06:40 · Lisbon → Porto');
    expect(line('journey', { d1: '2027-05-14', t1: '08:05', p1: 'Lisbon', d2: '2027-05-14', t2: '10:55', p2: 'Porto' })).toBe('Fri 14 May · 08:05 → 10:55 · Lisbon → Porto');
    expect(line('journey', { d1: '2027-05-14' })).toBe('Fri 14 May');
  });
  it('hotels count the nights', () => {
    expect(line('stay', { d1: '2027-05-12', t1: '15:00', d2: '2027-05-15', t2: '11:00' })).toBe('Wed 12 May 15:00 → Sat 15 May 11:00 · 3 nights');
    expect(line('stay', { d1: '2027-05-12', d2: '2027-05-13' })).toBe('Wed 12 May → Thu 13 May · 1 night');
  });
  it('car hire has no nights', () => {
    expect(line('hire', { d1: '2027-05-12', t1: '10:00', d2: '2027-05-15', t2: '17:00' })).toBe('Wed 12 May 10:00 → Sat 15 May 17:00');
  });
  it('one date, a time and a place, or several days', () => {
    expect(line('event', { d1: '2027-05-13', t1: '20:30', p1: 'Alfama' })).toBe('Thu 13 May · 20:30 · Alfama');
    expect(line('event', { d1: '2027-05-13', d2: '2027-05-15' })).toBe('Thu 13 May → Sat 15 May');
    expect(line('event', {})).toBe('');
  });
});

describe('reading it back', () => {
  it('gives the same line and dates for every mix of filled boxes', () => {
    const D = ['', '2027-05-10', '2027-05-13', '2027-05-14'], T1 = ['', '00:00', '23:55'], T2 = ['', '06:40', '11:00'];
    let n = 0;
    for (const s of ['journey', 'hire', 'stay', 'event'] as Shape[])
      for (const d1 of D) for (const d2 of D) for (const t1 of T1) for (const t2 of T2)
        for (const [p1, p2] of [['', ''], ['Nara', ''], ['', 'Tokyo'], ['Nara', 'Tokyo · T2']]) {
          if (d1 && d2 && d2 < d1) continue;
          const w = when({ d1, t1, p1, d2, t2, p2 });
          const text = writeLine(s, w);
          const travel = s === 'journey' || s === 'hire';
          const b = booking({ kind: { journey: 'Flight', hire: 'Car hire', stay: 'Hotel', event: 'Tour' }[s], dateLine: text, dayIds: daysFor(trip, s, w),
            ...(travel ? { ...(t1 && { departs: t1 }), ...(t2 && { arrives: t2 }), ...(p1 && { from: p1 }), ...(p2 && { to: p2 }) } : {}) });
          const back = readWhen(trip, s, b);
          const tag = `${s} ${JSON.stringify(w)} "${text}"`;
          expect(isOwnLine(s, b, back), tag).toBe(false);
          expect(writeLine(s, back) || text, tag).toBe(writeLine(s, back));
          if (text) expect(writeLine(s, back), tag).toBe(text);
          if (d1) expect(back.d1, tag).toBe(d1);
          if (d1 && d2 && d1 !== d2) expect(back.d2, tag).toBe(d2);
          expect(back.t1, tag).toBe(t1);
          if (s !== 'event') expect(back.t2, tag).toBe(t2);
          expect(daysFor(trip, s, back), tag).toEqual(daysFor(trip, s, w));
          n++;
        }
    expect(n).toBeGreaterThan(500);
  });
  it('keeps wording it would not have written itself', () => {
    for (const [kind, dateLine] of [['Hotel', '12 → 15 May · 3 nights · Lisbon'], ['Flight', 'Early May, to be confirmed'], ['Insurance', '12 → 16 May · whole trip'], ['Tour', 'Mon 13 May · 10:00']]) {
      const b = booking({ kind, dateLine });
      const s = shapeOf(b);
      expect(isOwnLine(s, b, readWhen(trip, s, b)), dateLine).toBe(true);
    }
  });
  it('makes a fair start from older wording, and from the ticked days', () => {
    expect(readWhen(trip, 'stay', booking({ dateLine: '12 → 15 May · 3 nights · Lisbon' }))).toMatchObject({ d1: '2027-05-12', d2: '2027-05-15' });
    expect(readWhen(trip, 'journey', booking({ dateLine: 'Sat 15 May · Nara → Tokyo' }))).toMatchObject({ d1: '2027-05-15', d2: '2027-05-15', p1: 'Nara', p2: 'Tokyo' });
    expect(readWhen(trip, 'stay', booking({ dayIds: trip.days.slice(1, 4).map((d) => d.id) }))).toMatchObject({ d1: '2027-05-13', d2: '2027-05-15' });
    // A weekday that doesn't fit the date: don't trust it.
    expect(readWhen(trip, 'event', booking({ dateLine: 'Mon 13 May · 10:00' })).d1).toBe('');
    // Not a month.
    expect(readWhen(trip, 'event', booking({ dateLine: 'Room 12 Marina' })).d1).toBe('');
  });
});

describe('days and years', () => {
  it('ticks every hotel day, only the ends of a car hire, and nothing outside the trip', () => {
    const span = when({ d1: '2027-05-12', d2: '2027-05-15' });
    expect(nums(daysFor(trip, 'stay', span))).toEqual([1, 2, 3, 4]);
    expect(nums(daysFor(trip, 'hire', span))).toEqual([1, 4]);
    expect(nums(daysFor(trip, 'journey', when({ d1: '2027-05-11', d2: '2027-05-12' })))).toEqual([1]);
    expect(daysFor(trip, 'event', when({ d1: '2027-06-20' }))).toEqual([]);
    expect(daysFor(trip, 'event', NO_WHEN)).toEqual([]);
  });
  const newYear = resizeDays(moveTrip(trip, '2027-01-01'), '2027-01-01', '2027-01-05');
  it('a flight on 31 December before a January trip is in the year before', () => {
    const w = when({ d1: '2026-12-31', t1: '23:55', d2: '2027-01-01', t2: '06:40' });
    const b = booking({ kind: 'Flight', dateLine: writeLine('journey', w), departs: '23:55', arrives: '06:40' });
    expect(b.dateLine).toBe('Thu 31 Dec 23:55 → Fri 1 Jan 06:40');
    expect(readWhen(newYear, 'journey', b)).toMatchObject(w);
    expect(shiftDateText(b.dateLine, '2027-01-01', 1)).toBe('Fri 1 Jan 23:55 → Sat 2 Jan 06:40');
  });
  it('a date months before the trip keeps its year, by its weekday', () => {
    const w = when({ d1: '2027-02-10', t1: '10:00', p1: 'Alfama' });
    const b = booking({ kind: 'Ticket', dateLine: writeLine('event', w) });
    expect(readWhen(trip, 'event', b)).toEqual(w);
    expect(shiftDateText(b.dateLine, '2027-05-12', 1)).toBe('Thu 11 Feb · 10:00 · Alfama');
  });
  it('the line and the days still agree after the whole trip moves', () => {
    const w = when({ d1: '2027-05-13', t1: '15:00', d2: '2027-05-15', t2: '11:00' });
    const t = { ...trip, bookings: [booking({ kind: 'Hotel', dateLine: writeLine('stay', w), dayIds: daysFor(trip, 'stay', w) })] };
    for (const start of ['2027-08-30', '2027-12-30', '2028-02-27']) {
      const m = moveTrip(t, start), b = m.bookings[0], r = readWhen(m, 'stay', b);
      expect(isOwnLine('stay', b, r), b.dateLine).toBe(false);
      expect(r.d1).toBe(addDays(start, 1));
      expect(daysFor(m, 'stay', r)).toEqual(b.dayIds);
    }
  });
});

describe('an overnight journey on the plan', () => {
  const b = booking({ kind: 'Flight', dateLine: 'Thu 13 May 23:55 → Fri 14 May 06:40', departs: '23:55', arrives: '06:40', dayIds: [trip.days[1].id, trip.days[2].id] });
  it('counts by departure on the first day and by arrival on the second', () => {
    expect(timeOnDay(trip, b, trip.days[1].id)).toBe('23:55');
    expect(timeOnDay(trip, b, trip.days[2].id)).toBe('06:40');
    const train = booking({ id: 'b2', kind: 'Train', dateLine: 'Fri 14 May · 09:00', departs: '09:00', dayIds: [trip.days[2].id] });
    expect(travelBookings({ ...trip, bookings: [train, b] }, trip.days[2].id).map((x) => x.id)).toEqual(['b1', 'b2']);
  });
  it('an arrival time alone is not taken for a departure', () => {
    expect(ticketTimes(booking({ kind: 'Flight', dateLine: 'Fri 14 May · arrives 10:55', arrives: '10:55' }))).toEqual({ departs: undefined, arrives: '10:55' });
  });
});
