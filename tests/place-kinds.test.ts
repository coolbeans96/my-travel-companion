import { describe, expect, it } from 'vitest';
import type { Place, Trip } from '../src/model/schema';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip } from '../src/model/validate';
import { KINDS, areasByDay, kindOf, searchPlaces, setKind } from '../src/logic/placeKinds';
import { placesNear } from '../src/logic/itinerary';
import { toPlaces } from '../src/logic/places';
import { merge3 } from '../src/sync/merge';

const place = (over: Partial<Place> = {}): Place => ({
  id: 'p1', name: 'Laundry', category: 'sight', areaId: '', url: '', lat: null, lng: null,
  note: '', tags: '', list: '', visited: false, areaGuessed: false, ...over,
});
const demoTrip = (): Trip => normalizeTrip(structuredClone(demo));

describe('the Others type', () => {
  it('is stored as a sight with a mark, so older versions keep it', () => {
    const p = place({ category: 'food', tags: 'gifts; late' });
    setKind(p, 'other');
    expect(p.category).toBe('sight');
    expect(p.tags).toBe('gifts; late; type:other');
    expect(kindOf(p)).toBe('other');
    const t = demoTrip();
    t.places = [p];
    expect(kindOf(normalizeTrip(structuredClone(t)).places[0])).toBe('other');
  });

  it('goes back to any other type, leaving other tags alone', () => {
    for (const k of KINDS) {
      const p = place({ tags: 'gifts; type:other' });
      setKind(p, k);
      expect(kindOf(p)).toBe(k);
      setKind(p, 'sight');
      expect(p.tags).toBe('gifts');
    }
  });

  it('gives way when an older version picks a real type', () => {
    expect(kindOf(place({ category: 'food', tags: 'type:other' }))).toBe('food');
  });

  it('does not touch the tags of a place that never was one', () => {
    const p = place({ tags: 'a;b' });
    setKind(p, 'food');
    expect(p.tags).toBe('a;b');
  });

  it('survives an older phone editing the same place', () => {
    const base = place();
    const ours = place();
    setKind(ours, 'other');
    expect(kindOf(merge3(base, { ...base, note: 'Open late' }, ours) as Place)).toBe('other');
  });

  it('is never guessed by an import', () => {
    const r = toPlaces(demoTrip(), [{ name: 'Somewhere', url: '', lat: null, lng: null, note: '', tags: 'type:other', list: '', address: '' }]);
    expect(kindOf(r.places[0])).toBe('sight');
  });

  it('is listed near a day by itself, not among the sights', () => {
    const t = demoTrip();
    const day = t.days.find((d) => d.areaIds.length)!;
    const p = place({ areaId: day.areaIds[0] });
    setKind(p, 'other');
    t.places = [p];
    expect(placesNear(t, day, 'sight')).toEqual([]);
    expect(placesNear(t, day, 'other')).toEqual([p]);
  });
});

describe('areas in day order', () => {
  it('goes by the first day in each area, then areas with no day', () => {
    const t = demoTrip();
    t.areas = ['late', 'none', 'early', 'both'].map((id) => ({ ...t.areas[0], id, name: id }));
    t.days.forEach((d) => { d.areaIds = []; });
    t.days[0].areaIds = ['early'];
    t.days[1].areaIds = ['both'];
    t.days[3].areaIds = ['both', 'late'];
    expect(areasByDay(t)).toEqual(['early', 'both', 'late', 'none']);
  });
  it('keeps the order within one day', () => {
    const t = demoTrip();
    t.areas = ['b', 'a'].map((id) => ({ ...t.areas[0], id, name: id }));
    t.days.forEach((d) => { d.areaIds = []; });
    t.days[0].areaIds = ['a', 'b'];
    expect(areasByDay(t)).toEqual(['a', 'b']);
  });
});

describe('searching places', () => {
  it('finds names, notes and area names, ignoring accents, but not the hidden mark', () => {
    const t = demoTrip();
    t.areas = [{ ...t.areas[0], id: 'x', name: 'Belém' }];
    const p = place({ areaId: 'x', note: 'Coins only' });
    setKind(p, 'other');
    t.places = [p, place({ id: 'p2', name: 'Café' })];
    const ids = (q: string) => searchPlaces(t, q).map((x) => x.id);
    expect(ids('')).toEqual(['p1', 'p2']);
    expect(ids('belem')).toEqual(['p1']);
    expect(ids('coins')).toEqual(['p1']);
    expect(ids('cafe')).toEqual(['p2']);
    expect(ids('type:other')).toEqual([]);
  });
});
