import { describe, expect, it } from 'vitest';
import { normalizeTrip } from '../src/model/validate';
import { renameArea } from '../src/logic/places';
import { dayEnds, endsAtHotel, hotelStop } from '../src/logic/stops';
import demo from '../src/model/demo-trip.json';

const trip = () => normalizeTrip(demo);

describe('renaming areas', () => {
  it('renames when the name is new', () => {
    const t = trip();
    const a = t.areas[0];
    expect(renameArea(t, a.id, '  New name ')).toBe('renamed');
    expect(t.areas[0].name).toBe('New name');
  });

  it('merges into an area with the same name, moving days, places and shopping', () => {
    const t = trip();
    const [into, from] = t.areas;
    into.lat = 38.71; into.lng = -9.14; into.radiusKm = 1;
    from.lat = 38.73; from.lng = -9.14; from.radiusKm = 1;
    t.days[0].areaIds = [into.id, from.id];
    t.days[1].areaIds = [from.id];
    t.places[0].areaId = from.id;
    t.shopping.items.push({ id: 'x', name: 'Tea', shops: [], note: '', forIds: [], areaIds: [from.id], areaManual: true, done: false });
    const n = t.areas.length;

    expect(renameArea(t, from.id, into.name.toUpperCase())).toBe('merged');
    expect(t.areas.length).toBe(n - 1);
    expect(t.areas.some((a) => a.id === from.id)).toBe(false);
    expect(t.days[0].areaIds).toEqual([into.id]);
    expect(t.days[1].areaIds).toEqual([into.id]);
    expect(t.places[0].areaId).toBe(into.id);
    expect(t.shopping.items.at(-1)!.areaIds).toEqual([into.id]);
    // 2.2 km apart plus the other circle's 1 km.
    expect(into.radiusKm).toBeGreaterThan(3.1);
    expect(into.radiusKm).toBeLessThan(3.4);
  });
});

describe('hotel at the start and end of a day', () => {
  it('starts at last night’s hotel and ends at tonight’s, but not before check-in', () => {
    const t = trip();
    t.days[0].stay = 'Hotel A';
    t.days[1].stay = 'Hotel B';
    expect(dayEnds(t, t.days[0].id)).toEqual({ start: '', end: 'Hotel A' });
    expect(dayEnds(t, t.days[1].id)).toEqual({ start: 'Hotel A', end: 'Hotel B' });
    expect(dayEnds(t, t.days[1].id, '')).toEqual({ start: 'Hotel A', end: '' });
  });

  it('follows swapped days: the start is the hotel of the plan shown the day before', () => {
    const t = trip();
    t.days.forEach((d, i) => (d.stay = `Hotel ${i + 1}`));
    const ids = t.days.map((d) => d.id);
    t.planOrder = [ids[0], ids[2], ids[1], ...ids.slice(3)];
    expect(dayEnds(t, ids[1]).start).toBe('Hotel 3');
    expect(dayEnds(t, ids[2]).start).toBe('Hotel 1');
  });

  it('takes the hotel’s pin from its booking', () => {
    const t = trip();
    const b = t.bookings.find((x) => /hotel/i.test(x.kind))!;
    b.geo = { lat: 1, lng: 2, query: 'x', manual: true };
    const s = hotelStop(t, b.title.toLowerCase());
    expect(s.geo).toEqual(b.geo);
    expect(s.mapQuery).toBe(b.mapQuery);
    expect(hotelStop(t, 'Nowhere Inn').geo).toBeNull();
  });

  it('knows when the day ends at tonight’s hotel', () => {
    expect(endsAtHotel([{ name: 'Hotel A' }, { name: 'Museum' }, { name: 'hotel a ' }], 'Hotel A')).toBe(true);
    expect(endsAtHotel([{ name: 'Museum' }], 'Museum')).toBe(false);
    expect(endsAtHotel([{ name: 'A' }, { name: 'B' }], '')).toBe(false);
  });
});
