import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip } from '../src/model/validate';
import type { Trip } from '../src/model/schema';
import { deepEqual, merge3 } from '../src/sync/merge';
import { splitTrip } from '../src/sync/model';
import { mergeIntoShared } from '../src/sync/importMerge';

const trip = (): Trip => normalizeTrip(structuredClone(demo));
const clone = <T>(v: T): T => structuredClone(v);
const m = (b: Trip, o: Trip, t: Trip) => merge3(b, o, t) as Trip;

describe('importing a file into a shared trip', () => {
  it('keeps others’ changes made after the export', () => {
    const exported = trip();
    const snapshot = splitTrip(exported);
    // Meanwhile, someone else adds an expense to the shared trip…
    const now = clone(exported);
    now.expenses.push({ ...clone(exported.expenses[0]), id: 'e-partner', what: 'Partner’s lunch' });
    // …and the exported file is edited (e.g. a day moved).
    const file = clone(exported);
    file.days[0].title = 'Edited in the file';
    const out = mergeIntoShared(now, file, snapshot);
    expect(out.days[0].title).toBe('Edited in the file');
    expect(out.expenses.some((e) => e.id === 'e-partner')).toBe(true);
  });

  it('without a snapshot the file wins where it differs', () => {
    const now = trip();
    const file = clone(now);
    file.name = 'From the file';
    file.expenses = [];
    const out = mergeIntoShared(now, file, null);
    expect(out.name).toBe('From the file');
    expect(out.expenses).toEqual([]);
    expect(out.id).toBe(now.id);
  });
});

describe('merging two people’s changes', () => {
  it('keeps changes to different things', () => {
    const base = trip();
    const ours = clone(base);
    const theirs = clone(base);
    ours.name = 'Our name';
    theirs.days[0].title = 'Their day title';
    const out = m(base, ours, theirs);
    expect(out.name).toBe('Our name');
    expect(out.days[0].title).toBe('Their day title');
  });

  it('keeps expenses both people added, in order', () => {
    const base = trip();
    const ours = clone(base);
    const theirs = clone(base);
    const e = base.expenses[0];
    ours.expenses.push({ ...clone(e), id: 'e-ours', what: 'Coffee' });
    theirs.expenses.push({ ...clone(e), id: 'e-theirs', what: 'Tram' });
    const out = m(base, ours, theirs);
    expect(out.expenses.map((x) => x.id).slice(-2)).toEqual(['e-theirs', 'e-ours']);
    expect(out.expenses.length).toBe(base.expenses.length + 2);
  });

  it('edits to different fields of the same stop are both kept', () => {
    const base = trip();
    const ours = clone(base);
    const theirs = clone(base);
    ours.days[1].stops[0].time = '09:45';
    theirs.days[1].stops[0].notes = 'Bring water';
    const s = m(base, ours, theirs).days[1].stops[0];
    expect(s.time).toBe('09:45');
    expect(s.notes).toBe('Bring water');
  });

  it('the same field changed on both phones: the one saving now wins', () => {
    const base = trip();
    const ours = clone(base);
    const theirs = clone(base);
    ours.days[1].stops[0].time = '09:45';
    theirs.days[1].stops[0].time = '10:30';
    expect(m(base, ours, theirs).days[1].stops[0].time).toBe('09:45');
  });

  it('a deletion goes through when the other phone didn’t touch the item', () => {
    const base = trip();
    const ours = clone(base);
    const theirs = clone(base);
    const gone = base.expenses[0].id;
    theirs.expenses = theirs.expenses.filter((x) => x.id !== gone);
    ours.expenses[1].what = 'Edited here';
    const out = m(base, ours, theirs);
    expect(out.expenses.some((x) => x.id === gone)).toBe(false);
    expect(out.expenses.find((x) => x.id === base.expenses[1].id)?.what).toBe('Edited here');
  });

  it('an item deleted on one phone but edited on the other is kept', () => {
    const base = trip();
    const ours = clone(base);
    const theirs = clone(base);
    const id = base.expenses[0].id;
    theirs.expenses = theirs.expenses.filter((x) => x.id !== id);
    ours.expenses[0].what = 'Still needed';
    expect(m(base, ours, theirs).expenses.find((x) => x.id === id)?.what).toBe('Still needed');
  });

  it('packing ticks from two people are both kept', () => {
    const base = trip();
    const item = base.packing.items[0];
    item.packedBy = [];
    const ours = clone(base);
    const theirs = clone(base);
    ours.packing.items[0].packedBy = ['ana'];
    theirs.packing.items[0].packedBy = ['ben'];
    expect(m(base, ours, theirs).packing.items[0].packedBy.sort()).toEqual(['ana', 'ben']);
  });

  it('an untick on one phone and a tick on the other', () => {
    const base = trip();
    base.packing.items[0].packedBy = ['ana'];
    const ours = clone(base);
    const theirs = clone(base);
    ours.packing.items[0].packedBy = [];
    theirs.packing.items[0].packedBy = ['ana', 'ben'];
    expect(m(base, ours, theirs).packing.items[0].packedBy).toEqual(['ben']);
  });

  it('one phone reorders stops while the other adds one', () => {
    const base = trip();
    const ours = clone(base);
    const theirs = clone(base);
    ours.days[1].stops.reverse();
    const added = { ...clone(base.days[1].stops[0]), id: 'new-stop', name: 'Ice cream' };
    theirs.days[1].stops.splice(1, 0, added); // after the first stop
    const out = m(base, ours, theirs).days[1].stops.map((s) => s.id);
    const first = base.days[1].stops[0].id;
    expect(out.length).toBe(base.days[1].stops.length + 1);
    expect(out.indexOf('new-stop')).toBe(out.indexOf(first) + 1);
    expect(out.filter((x) => x !== 'new-stop')).toEqual(base.days[1].stops.map((s) => s.id).reverse());
  });

  it('nothing changed on one side gives the other side exactly', () => {
    const base = trip();
    const ours = clone(base);
    ours.subtitle = 'x';
    expect(m(base, ours, clone(base))).toEqual(ours);
    expect(m(base, clone(base), ours)).toEqual(ours);
  });

  it('works without a base (both added the same thing)', () => {
    const a = { id: 'x', name: 'A', note: 'n' };
    const b = { id: 'x', name: 'B', note: 'n' };
    expect(merge3(undefined, [a], [b])).toEqual([a]);
  });

  it('deepEqual ignores key order and missing-vs-undefined', () => {
    expect(deepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(deepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
  });
});
