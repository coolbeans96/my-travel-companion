import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip } from '../src/model/validate';
import type { Day, Leg, Stop } from '../src/model/schema';
import { applyPeople, blockedRemovals, fieldNow, mergeDay } from '../src/logic/formMerge';
import { blankLeg } from '../src/logic/stops';

const trip = () => normalizeTrip(structuredClone(demo));
const stop = (id: string): Stop => ({ id, time: '', name: id, mapQuery: '', notes: '', geo: null });
const leg = (mode: string): Leg => ({ ...blankLeg(), mode });
const day = (ids: string, legs: string[]): Day => ({ ...trip().days[0], stops: [...ids].map(stop), legs: legs.map(leg) });
const shape = (d: Day) => [d.stops.map((s) => s.id).join(''), d.legs.map((l) => l.mode)];

describe('saving a day someone else changed meanwhile', () => {
  it('saves the form as it is when nothing else changed', () => {
    const mine = day('ba', ['b-a']);
    expect(mergeDay(day('ab', ['a-b']), mine, day('ab', ['a-b']))).toBe(mine);
  });
  it('keeps their new stop, their tick and their title, and my edit', () => {
    const opened = day('ab', ['a-b']);
    const mine = { ...day('ab', ['a-b']), plan: 'My plan' };
    mine.stops[1].notes = 'my note';
    const now = { ...day('abc', ['a-b', 'b-c']), title: 'Their title' };
    now.stops[0].done = true;
    const out = mergeDay(opened, mine, now);
    expect(shape(out)).toEqual(['abc', ['a-b', 'b-c']]);
    expect(out).toMatchObject({ title: 'Their title', plan: 'My plan' });
    expect(out.stops[0].done).toBe(true);
    expect(out.stops[1].notes).toBe('my note');
  });
  it('travel details stay between the right stops', () => {
    // I add c at the end while they put x in the middle.
    expect(shape(mergeDay(day('ab', ['a-b']), day('abc', ['a-b', 'b-c']), day('axb', ['a-x', 'x-b'])))).toEqual(['axbc', ['a-x', 'x-b', 'b-c']]);
    // They removed b: nobody has looked up a to c yet, so it starts blank.
    const mine = { ...day('abc', ['a-b', 'b-c']), title: 'Mine' };
    expect(shape(mergeDay(day('abc', ['a-b', 'b-c']), mine, day('ac', [''])))).toEqual(['ac', ['']]);
  });
  it('a stop I removed stays removed', () => {
    const now = { ...day('abc', ['a-b', 'b-c']), title: 'Theirs' };
    expect(shape(mergeDay(day('abc', ['a-b', 'b-c']), day('ac', ['a-c']), now))).toEqual(['ac', ['a-c']]);
    // Even if it was ticked, or got its map pin, while the form was open.
    now.stops[1].geo = { lat: 1, lng: 1, query: 'b', manual: false };
    expect(shape(mergeDay(day('abc', ['a-b', 'b-c']), day('ac', ['a-c']), now))).toEqual(['ac', ['a-c']]);
  });
});

describe('saving trip settings someone else changed meanwhile', () => {
  const drafts = () => trip().travellers.map(({ id, name, short }) => ({ id, name, short }));
  it('only fields I touched are saved', () => {
    expect(fieldNow('Old', 'Old', 'Theirs')).toBe('Theirs');
    expect(fieldNow('Old', 'Mine', 'Theirs')).toBe('Mine');
  });
  it('keeps a person they added, and my rename', () => {
    const t = trip();
    t.travellers.push({ id: 'new', name: 'Newcomer', short: 'New' });
    const mine = drafts();
    mine[0].name = 'Renamed';
    const out = applyPeople(t, drafts(), mine);
    expect(out.travellers.map((x) => x.name)).toEqual(['Renamed', trip().travellers[1].name, 'Newcomer']);
    expect(out.expenses).toEqual(t.expenses);
  });
  it('adds and removes people, but never someone on an expense', () => {
    const t = trip();
    t.travellers.push({ id: 'free', name: 'Free', short: 'Fre' });
    const opened = t.travellers.map(({ id, name, short }) => ({ id, name, short }));
    const out = applyPeople(t, opened, [...opened.slice(0, 2), { name: 'Extra', short: '' }]);
    expect(out.travellers.map((x) => x.name).slice(2)).toEqual(['Extra']);
    const payer = t.expenses[0].paidBy;
    const without = opened.filter((p) => p.id !== payer);
    expect(blockedRemovals(opened, without, t)).toHaveLength(1);
    expect(applyPeople(t, opened, without).travellers.some((x) => x.id === payer)).toBe(true);
  });
});
