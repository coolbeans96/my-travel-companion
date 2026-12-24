import { describe, expect, it } from 'vitest';
import { dayProgress, planDone } from '../src/logic/today';
import { crossesMidnight, isTonightStay, setStopDone, shiftStops, timeMoves, tonightStay, undoMoves } from '../src/logic/stops';
import { dayViews } from '../src/logic/dayswap';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';
import type { Day, Stop, Trip } from '../src/model/schema';

const stop = (id: string, time: string, done = false): Stop => ({ id, time, name: id, mapQuery: '', notes: '', geo: null, ...(done ? { done: true } : {}) });
const day = (...stops: Stop[]) => ({ id: 'd', stops, legs: [] }) as unknown as Day;
const at = (h: number, m = 0) => h * 60 + m;

describe('now and next when running late', () => {
  const d = day(stop('museum', '11:00', true), stop('lunch', '13:00'), stop('park', '15:00'), stop('dinner', '19:00'));

  it('moves on by the clock to a stop not reached yet', () => {
    expect(dayProgress(d.stops, at(13, 5))).toMatchObject({ current: 1, next: 2 });
  });

  it('forgetting to tick never gets the screen stuck', () => {
    expect(dayProgress(d.stops, at(15, 1))).toMatchObject({ current: 2, next: 3 });
  });

  it('moving the stop I’m not at yet makes it Next again, and undo puts it back', () => {
    const later = shiftStops(d, 1, 15);
    const moves = timeMoves(d, later);
    expect(dayProgress(later.stops, at(13, 5))).toMatchObject({ current: 0, next: 1, minutesUntil: 10 });
    const back = undoMoves(later, moves);
    expect(back).toEqual(d);
    expect(dayProgress(back.stops, at(13, 5))).toMatchObject({ current: 1, next: 2 });
  });

  it('undo still works after moving earlier leaves nothing next', () => {
    const two = day(stop('lunch', '13:00'), stop('park', '13:15'));
    const early = shiftStops(two, 1, -15);
    expect(dayProgress(early.stops, at(13, 5))).toMatchObject({ current: 1, next: -1 });
    expect(undoMoves(early, timeMoves(two, early))).toEqual(two);
  });

  it('undo brings back times exactly as written, and leaves stops without times alone', () => {
    const odd = day(stop('a', '~9.30'), stop('b', ''), stop('c', 'Morning'), stop('e', '2pm'));
    const moved = shiftStops(odd, 0, 30);
    expect(moved.stops.map((s) => s.time)).toEqual(['~10:00', '', 'Morning', '14:30']);
    const moves = timeMoves(odd, moved);
    expect(moves.map((m) => m.id)).toEqual(['a', 'e']);
    expect(undoMoves(moved, moves)).toEqual(odd);
  });

  it('undo follows stops by id, and keeps times and ticks changed since', () => {
    const moved = shiftStops(d, 1, 30);
    const moves = timeMoves(d, moved);
    const since = setStopDone({ ...moved, stops: [moved.stops[3], { ...moved.stops[1], time: '14:00' }, moved.stops[2]] }, 'park', true);
    expect(undoMoves(since, moves).stops.map((s) => [s.id, s.time, !!s.done])).toEqual([
      ['dinner', '19:00', false], ['lunch', '14:00', false], ['park', '15:00', true],
    ]);
  });

  it('knows when a move would pass midnight', () => {
    const late = day(stop('a', '20:00'), stop('b', '23:30'), stop('c', ''));
    expect(crossesMidnight(late.stops, 0, 15)).toBe(false);
    expect(crossesMidnight(late.stops, 0, 30)).toBe(true);
    expect(crossesMidnight(late.stops, 2, 60)).toBe(false);
    expect(crossesMidnight(day(stop('a', '00:10')).stops, 0, -15)).toBe(true);
  });
});

describe('when the day’s plan is done', () => {
  const plan = (stops: Stop[], now: number) => planDone(stops, dayProgress(stops, now));
  it('not while the last stop is in progress', () => {
    const s = [stop('a', '09:00', true), stop('b', '19:00')];
    expect(dayProgress(s, at(19, 30))).toMatchObject({ current: 1, next: -1 });
    expect(plan(s, at(19, 30))).toBe(false);
  });
  it('once the last stop is ticked off', () => {
    expect(plan([stop('a', '09:00', true), stop('b', '19:00', true)], at(19, 30))).toBe(true);
    // All ticked off early.
    expect(plan([stop('a', '09:00', true), stop('b', '19:00', true)], at(12))).toBe(true);
  });
  it('stops without times are done only when ticked', () => {
    expect(plan([stop('x', ''), stop('y', '')], at(23))).toBe(false);
    expect(plan([stop('x', '', true), stop('y', '')], at(23))).toBe(false);
    expect(plan([stop('x', '', true), stop('y', '', true)], at(9))).toBe(true);
  });
  it('a day with no stops has no plan to finish', () => {
    expect(plan([], at(12))).toBe(false);
  });
});

describe('tonight’s stay', () => {
  const trip = (): Trip => normalizeTrip(structuredClone(demo));
  const tonight = (t: Trip, slot: number) => tonightStay(t, dayViews(t)[slot]);

  it('uses the saved hotel’s position', () => {
    const t = trip();
    const h = t.bookings.find((b) => b.kind === 'Hotel')!;
    expect(tonight(t, 0)).toEqual({ name: h.title, target: `${h.geo!.lat},${h.geo!.lng}` });
  });

  it('finds the booked hotel when the day calls it something else', () => {
    const t = trip();
    const [first, second] = t.bookings.filter((b) => b.kind === 'Hotel');
    // Day 4 is check-out of the first hotel and check-in at the second.
    expect(first.dayIds).toContain(t.days[3].id);
    t.days[3].stay = 'Guesthouse near the river';
    expect(tonight(t, 3)).toEqual({ name: second.title, target: `${second.geo!.lat},${second.geo!.lng}` });
    second.geo = null;
    second.mapQuery = 'Ribeira guesthouse';
    t.places = [];
    t.days.forEach((d) => { d.stops = []; });
    expect(tonight(t, 3)?.target).toBe('Ribeira guesthouse');
  });

  it('never picks the hotel you checked out of today', () => {
    const t = trip();
    t.bookings = t.bookings.filter((b) => b.kind !== 'Hotel').concat({ ...t.bookings.find((b) => b.kind === 'Hotel')!, dayIds: t.days.slice(0, 4).map((d) => d.id) });
    t.days[3].stay = 'Ana’s flat';
    expect(tonight(t, 3)).toEqual({ name: 'Ana’s flat', target: 'Ana’s flat, Porto' });
  });

  it('knows a stop is the hotel by name, or by being at the same spot', () => {
    const stay = { name: 'Example Hotel', target: '38.7100,-9.1400' };
    const s = (name: string, lat?: number, lng?: number): Stop => ({ ...stop(name, ''), geo: lat === undefined ? null : { lat, lng: lng!, query: '', manual: false } });
    expect(isTonightStay(s('example hotel '), stay, 'Our hotel')).toBe(true);
    expect(isTonightStay(s('Our hotel'), stay, 'Our hotel')).toBe(true);
    expect(isTonightStay(s('Check in', 38.7103, -9.1403), stay, 'Our hotel')).toBe(true);
    expect(isTonightStay(s('Café', 38.7100, -9.1420), stay, 'Our hotel')).toBe(false);
    expect(isTonightStay(s('Café'), stay, 'Our hotel')).toBe(false);
    expect(isTonightStay(s('Café', 38.71, -9.14), { name: 'Flat', target: 'Flat, Porto' }, 'Flat')).toBe(false);
  });

  it('is nothing when no stay is set', () => {
    expect(tonight(trip(), 4)).toBeNull();
  });
});
