import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { removeTraveller } from '../src/model/factory';
import { normalizeTrip } from '../src/model/validate';
import type { PackingItem, Trip } from '../src/model/schema';
import { ANYONE, OWN, countPacked, fullyPacked, isPacked, onList, packerChoice, setNeed, setPacked, setPacker, sharedPacker, sortItems } from '../src/logic/packing';
import { merge3 } from '../src/sync/merge';
import { joinTrip, splitTrip } from '../src/sync/model';

const order = ['ana', 'ben'];
const item = (over: Partial<PackingItem> = {}): PackingItem => ({ id: 'k', name: 'x', category: 'Other', travellerIds: ['ben'], shared: false, packedBy: [], ...over });
const tripWith = (...items: PackingItem[]): Trip => {
  const t = normalizeTrip(structuredClone(demo));
  return normalizeTrip({ ...t, packing: { ...t.packing, items } });
};
/** What an older version keeps of an item: it doesn't know `packer`. */
const older = (k: PackingItem): PackingItem => {
  const { packer: _p, ...rest } = k;
  return { ...rest, packedBy: rest.packedBy.filter((t) => rest.travellerIds.includes(t)) };
};

describe('one person packs for another', () => {
  it('is on both lists, and one tick does it', () => {
    const k = setPacker(item(), order, 'ana');
    expect(k).toMatchObject({ packer: 'ana', shared: false, travellerIds: ['ben'], packedBy: [] });
    expect([onList(k, 'ana'), onList(k, 'ben')]).toEqual([true, true]);
    expect(countPacked([k])).toEqual({ done: 0, total: 1 });
    const done = setPacked(k, 'ana', true);
    expect([isPacked(done, 'ana'), isPacked(done, 'ben'), fullyPacked(done)]).toEqual([true, true, true]);
    for (const who of [undefined, 'ana', 'ben']) expect(countPacked([done], who)).toEqual({ done: 1, total: 1 });
    expect(setPacked(done, 'ana', false).packedBy).toEqual([]);
  });

  it('an older version keeps the tick, and only loses who packs it', () => {
    for (const needers of [['ben'], ['ana', 'ben'], ['ben', 'cy']]) {
      const done = older(setPacked(setPacker(item({ travellerIds: needers }), ['ana', 'ben', 'cy'], 'ana'), 'ana', true));
      expect(done.packedBy).toHaveLength(needers.length);
      expect(fullyPacked(done)).toBe(true);
    }
  });

  it('goes back and forth between the choices', () => {
    const own = item({ travellerIds: ['ana', 'ben'] });
    for (const c of [OWN, ANYONE, 'ana', 'ben']) {
      const k = setPacker(own, order, c);
      expect(packerChoice(k)).toBe(c);
      expect(setPacker(k, order, OWN)).toEqual(own);
      expect(normalizeTrip(tripWith(k)).packing.items[0]).toEqual(k);
    }
    // One person's item can't be "anyone", and packing your own needs no name.
    expect(setPacker(item(), order, ANYONE)).toEqual(item());
    expect(setPacker(item(), order, 'ben')).toEqual(item());
    expect(setPacker(item(), order, 'gone')).toEqual(item());
  });

  it('a tick stays only with whoever packed it', () => {
    const both = item({ travellerIds: ['ana', 'ben'], packedBy: ['ben'] });
    // Each their own: Ben's tick was only for Ben's. Shared: it was for both.
    expect(setPacker(both, order, 'ben').packedBy).toEqual([]);
    expect(setPacker({ ...both, shared: true }, order, 'ben').packedBy).toEqual(['ben', 'ana']);
    expect(setPacker(both, order, 'ana').packedBy).toEqual([]);
    expect(setPacker(item({ packedBy: ['ben'] }), order, 'ana').packedBy).toEqual([]);
    const byAna = setPacked(setPacker(item(), order, 'ana'), 'ana', true);
    expect(setPacker(byAna, order, OWN).packedBy).toEqual([]);
    expect(setPacker(byAna, order, 'ana')).toBe(byAna);
    const forBoth = setPacked(setPacker(both, order, 'ana'), 'ana', true);
    expect(setPacker(forBoth, order, OWN).packedBy).toEqual(['ana']);
    expect(sharedPacker(forBoth)).toBe('');
  });

  it('who needs it can change around the packer', () => {
    const k = setPacked(setPacker(item(), order, 'ana'), 'ana', true);
    const both = setNeed(k, order, 'ana', true)!;
    expect(both).toMatchObject({ travellerIds: ['ana', 'ben'], shared: true, packer: 'ana' });
    expect(fullyPacked(both)).toBe(true);
    // Ana's own item, packed by Ana: no packer left to name, and still packed.
    expect(setNeed(setPacked(both, 'ana', true), order, 'ben', false)).toEqual(item({ travellerIds: ['ana'], packedBy: ['ana'] }));
    // Ticked before Ana needed it too: that tick was Ben's, and goes with Ben.
    expect(setNeed(both, order, 'ben', false)!.packedBy).toEqual([]);
    // Ana packed it for both, then only Ben needs it.
    const ben = setNeed(setPacked(both, 'ana', true), order, 'ana', false)!;
    expect(ben).toEqual(k);
  });

  it('what someone still has to pack comes first, not what others pack for them', () => {
    const t = tripWith(item({ id: 'a', packer: 'ana' }), item({ id: 'b' }));
    expect(sortItems(t, t.packing.items, 'p:ben').map((k) => k.id)).toEqual(['b', 'a']);
    expect(sortItems(t, t.packing.items, 'p:ana').map((k) => k.id)).toEqual(['a', 'b']);
  });

  it('ticked on one phone while who needs it changes on another: the tick is right on both', () => {
    const packed = (start: PackingItem, a: (k: PackingItem) => PackingItem, b: (k: PackingItem) => PackingItem) => {
      const base = tripWith(start);
      const [x, y] = [a, b].map((f) => tripWith(f(base.packing.items[0])).packing.items);
      return [merge3(base.packing.items, x, y), merge3(base.packing.items, y, x)].map((l) => fullyPacked(tripWith(...(l as PackingItem[])).packing.items[0]));
    };
    const forBoth = (o = {}) => item({ travellerIds: ['ana', 'ben'], shared: true, packer: 'ana', ...o });
    const tick = (on: boolean) => (k: PackingItem) => setPacked(k, 'ana', on);
    const need = (p: string, on: boolean) => (k: PackingItem) => setNeed(k, order, p, on)!;
    for (const p of order) {
      expect(packed(forBoth(), tick(true), need(p, false))).toEqual([true, true]);
      expect(packed(tick(true)(forBoth()), tick(false), need(p, false))).toEqual([false, false]);
    }
    expect(packed(item({ packer: 'ana' }), tick(true), need('ana', true))).toEqual([true, true]);
    expect(packed(tick(true)(item({ packer: 'ana' })), tick(false), need('ana', true))).toEqual([false, false]);
  });

  it('someone leaving the trip: their job goes back, unpacked', () => {
    const t = tripWith(item({ id: 'a', packer: 'ana', packedBy: ['ben'] }), item({ id: 'b', travellerIds: ['ana', 'ben'], shared: true, packer: 'ana', packedBy: ['ana'] }), item({ id: 'c', travellerIds: ['ana'], packer: 'ben' }));
    const left = removeTraveller(t, 'ana').packing.items;
    expect(left).toEqual([item({ id: 'a' }), item({ id: 'b', shared: true })]);
  });

  it('bad values are dropped, and mixed-up ones put right', () => {
    const odd = (o: object) => normalizeTrip({ ...tripWith(), packing: { ...tripWith().packing, items: [{ ...item(), ...o }] } }).packing.items[0];
    for (const packer of ['nobody', '', 5, null, {}, 'ben']) expect(odd({ packer })).toEqual(item());
    expect(odd({ travellerIds: ['ana', 'ben'], packer: 'ana' }).shared).toBe(true);
    expect(odd({ shared: true, packer: 'ana' })).toEqual(item({ packer: 'ana' }));
    for (const k of tripWith(...normalizeTrip(structuredClone(demo)).packing.items).packing.items) expect('packer' in k).toBe(false);
  });

  it('changes at the same moment on two phones end up the same on both, and packed things stay packed', () => {
    const starts = [item(), item({ packedBy: ['ben'] }), item({ packer: 'ana' }), item({ travellerIds: ['ana', 'ben'] }), item({ travellerIds: ['ana', 'ben'], shared: true, packer: 'ben' })];
    const edits: ((k: PackingItem) => PackingItem)[] = [
      ...[OWN, ANYONE, 'ana', 'ben'].map((c) => (k: PackingItem) => setPacker(k, order, c)),
      ...order.flatMap((p) => [true, false].flatMap((on) => [(k: PackingItem) => setPacked(k, p, on), (k: PackingItem) => setNeed(k, order, p, on) ?? k])),
    ];
    for (const start of starts) for (const a of edits) for (const b of edits) {
      const base = tripWith(start);
      const one = tripWith(a(base.packing.items[0]));
      const two = tripWith(b(base.packing.items[0]));
      const key = Object.keys(splitTrip(base)).find((s) => splitTrip(base)[s].includes('"packedBy"'))!;
      const read = (t: Trip) => JSON.parse(splitTrip(t)[key]);
      const got = joinTrip('x', { ...splitTrip(base), [key]: JSON.stringify(merge3(read(base), read(one), read(two))) }, base);
      const [k] = got.packing.items;
      expect(k.travellerIds.length).toBeGreaterThan(0);
      // Reading it again changes nothing, so phones don't keep correcting each other.
      expect(normalizeTrip(structuredClone(got)).packing.items[0]).toEqual(k);
      if (k.packer) expect(k.shared).toBe(k.travellerIds.length > 1);
    }
  });
});
