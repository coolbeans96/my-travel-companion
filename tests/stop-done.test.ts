import { describe, expect, it } from 'vitest';
import type { Day, Stop } from '../src/model/schema';
import { dayProgress } from '../src/logic/today';
import { setStopDone } from '../src/logic/stops';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';

const stop = (id: string, time: string, done = false): Stop => ({ id, time, name: id, mapQuery: '', notes: '', geo: null, ...(done ? { done: true } : {}) });

describe('ticking stops off', () => {
  it('ticking a stop moves Today past it, even before its time', () => {
    const stops = [stop('a', '09:00', true), stop('b', '11:00', true), stop('c', '14:00')];
    // 10:00: by time "a" is now and "b" next, but both are ticked off.
    expect(dayProgress(stops, 600)).toMatchObject({ current: 1, next: 2 });
  });

  it('skips ticked stops when choosing what is next', () => {
    const stops = [stop('a', '09:00'), stop('b', '11:00', true), stop('c', '14:00')];
    expect(dayProgress(stops, 600)).toMatchObject({ current: 1, next: 2 });
    expect(dayProgress([stop('a', '09:00'), stop('b', '', true)], 600)).toMatchObject({ next: -1 });
  });

  it('without ticks, works by time as before', () => {
    expect(dayProgress([stop('a', '09:00'), stop('b', '11:00')], 600)).toMatchObject({ current: 0, next: 1 });
  });

  it('ticks and unticks, leaving the field out when not done', () => {
    const day = { stops: [stop('a', '')], legs: [] } as unknown as Day;
    const on = setStopDone(day, 'a', true);
    expect(on.stops[0].done).toBe(true);
    expect('done' in setStopDone(on, 'a', false).stops[0]).toBe(false);
  });

  it('keeps ticks through a save and load', () => {
    const raw = structuredClone(demo) as typeof demo & { days: { stops: Record<string, unknown>[] }[] };
    raw.days[0].stops[0].done = true;
    raw.days[0].stops[1].done = 'yes';
    const t = normalizeTrip(raw);
    expect(t.days[0].stops[0].done).toBe(true);
    expect(t.days[0].stops[1].done).toBeUndefined();
  });
});
