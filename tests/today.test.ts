import { describe, expect, it } from 'vitest';
import { bookingsOn, dayProgress, fmtUntil, parseTime, stillToBook, tripPhase } from '../src/logic/today';
import { swapDays } from '../src/logic/dayswap';
import { parseHash, tripHref } from '../src/router';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';
import type { Stop } from '../src/model/schema';

const stop = (time: string, name = time): Stop => ({ id: name, time, name, mapQuery: '', notes: '', geo: null });

describe('reading stop times', () => {
  it('understands common ways of writing a time', () => {
    expect(parseTime('09:30')).toBe(570);
    expect(parseTime('9.30')).toBe(570);
    expect(parseTime('9am')).toBe(540);
    expect(parseTime('9:30 pm')).toBe(21 * 60 + 30);
    expect(parseTime('12 am')).toBe(0);
    expect(parseTime('12pm')).toBe(720);
    expect(parseTime('~10:00')).toBe(600);
    expect(parseTime('14:00–16:00')).toBe(840);
    expect(parseTime('Noon')).toBe(720);
  });
  it('ignores text that is not a time', () => {
    expect(parseTime('')).toBeNull();
    expect(parseTime('Morning')).toBeNull();
    expect(parseTime('2 hours')).toBeNull();
    expect(parseTime('25:00')).toBeNull();
  });
});

describe('where you are in the day', () => {
  const stops = [stop('09:00', 'a'), stop('', 'b'), stop('12:30', 'c'), stop('19:00', 'd')];
  it('before the first stop, the first is next', () => {
    expect(dayProgress(stops, 8 * 60)).toEqual({ current: -1, next: 0, minutesUntil: 60 });
  });
  it('a stop without a time follows the one before', () => {
    expect(dayProgress(stops, 10 * 60)).toEqual({ current: 0, next: 1, minutesUntil: null });
  });
  it('counts down to the next timed stop', () => {
    expect(dayProgress(stops, 13 * 60)).toEqual({ current: 2, next: 3, minutesUntil: 360 });
  });
  it('after the last stop, nothing is next', () => {
    expect(dayProgress(stops, 22 * 60)).toEqual({ current: 3, next: -1, minutesUntil: null });
  });
  it('handles days with no times at all', () => {
    expect(dayProgress([stop('', 'x'), stop('', 'y')], 600)).toEqual({ current: -1, next: 0, minutesUntil: null });
    expect(dayProgress([], 600)).toEqual({ current: -1, next: -1, minutesUntil: null });
  });
  it('formats the wait', () => {
    expect(fmtUntil(0)).toBe('now');
    expect(fmtUntil(25)).toBe('in 25 min');
    expect(fmtUntil(60)).toBe('in 1 h');
    expect(fmtUntil(80)).toBe('in 1 h 20 min');
  });
});

describe('trip links', () => {
  it('a trip link without a section lets the trip choose', () => {
    expect(tripHref('t1')).toBe('#/trip/t1');
    expect(parseHash('#/trip/t1')).toEqual({ name: 'trip', tripId: 't1', tab: '', sub: '' });
    expect(parseHash(tripHref('t1', 'itinerary', '2'))).toEqual({ name: 'trip', tripId: 't1', tab: 'itinerary', sub: '2' });
    expect(parseHash('#/trip/t1/nonsense')).toMatchObject({ tab: '' });
  });
});

describe('trip phase', () => {
  const t = normalizeTrip(demo);
  it('before, during and after', () => {
    expect(tripPhase(t, '2027-05-10')).toEqual({ kind: 'before', daysToGo: 2 });
    const d = tripPhase(t, '2027-05-13');
    expect(d.kind).toBe('during');
    if (d.kind === 'during') {
      expect(d.view.slot).toBe(1);
      expect(d.tomorrow?.slot).toBe(2);
    }
    const last = tripPhase(t, '2027-05-16');
    expect(last.kind === 'during' && last.tomorrow).toBeNull();
    expect(tripPhase(t, '2027-05-17').kind).toBe('after');
  });
  it('follows swapped plans but keeps bookings on their dates', () => {
    const s = swapDays(t, 1, 2);
    const d = tripPhase(s, '2027-05-13');
    expect(d.kind === 'during' && d.view.content.id).toBe(t.days[2].id);
    expect(bookingsOn(s, 1).map((b) => b.id)).toEqual(bookingsOn(t, 1).map((b) => b.id));
  });
  it('lists what is still to book, soonest first', () => {
    const todo = stillToBook(t);
    expect(todo.every((b) => b.status === 'todo')).toBe(true);
    const firstDay = (id: string) => Math.min(...t.bookings.find((b) => b.id === id)!.dayIds.map((x) => t.days.findIndex((d) => d.id === x)).filter((x) => x >= 0));
    const order = todo.map((b) => firstDay(b.id)).map((x) => (Number.isFinite(x) ? x : 1e9));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
