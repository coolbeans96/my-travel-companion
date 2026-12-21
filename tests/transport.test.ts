import { describe, expect, it } from 'vitest';
import type { Leg, Stop } from '../src/model/schema';
import { blankLeg } from '../src/logic/stops';
import { chooseTransport, clearChoice, distanceKm, estimateMinutes, fmtMinutes, toggleShortlist, transportOptions } from '../src/logic/transport';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';

const stop = (lat: number, lng: number, name = 'x'): Stop => ({ id: name, time: '', name, mapQuery: '', notes: '', geo: { lat, lng, query: '', manual: false } });
// Lisbon: Rossio to Castelo de São Jorge is about 0.6 km.
const rossio = stop(38.7139, -9.1394, 'Rossio');
const castelo = stop(38.7139, -9.1335, 'Castelo');
// Lisbon to Porto, about 275 km.
const porto = stop(41.1496, -8.611, 'Porto');

describe('ways between stops', () => {
  it('measures straight-line distance', () => {
    expect(distanceKm(rossio.geo!, castelo.geo!)).toBeCloseTo(0.51, 1);
    expect(distanceKm(rossio.geo!, porto.geo!)).toBeGreaterThan(260);
  });

  it('offers every way for a short hop, walking about right', () => {
    const o = transportOptions(rossio, castelo);
    expect(o.map((x) => x.kind)).toEqual(['walk', 'transit', 'taxi', 'drive', 'cycle']);
    const walk = o.find((x) => x.kind === 'walk')!.minutes!;
    expect(walk).toBeGreaterThanOrEqual(6);
    expect(walk).toBeLessThanOrEqual(10);
  });

  it('leaves out walking and cycling for long journeys', () => {
    expect(transportOptions(rossio, porto).map((x) => x.kind)).toEqual(['transit', 'taxi', 'drive']);
  });

  it('offers everything, without times, when a stop has no map position', () => {
    const o = transportOptions({ ...rossio, geo: null }, castelo);
    expect(o).toHaveLength(5);
    expect(o.every((x) => x.minutes === null)).toBe(true);
  });

  it('rounds times sensibly and formats them', () => {
    expect(estimateMinutes('taxi', 40) % 5).toBe(0);
    expect(fmtMinutes(45)).toBe('45 min');
    expect(fmtMinutes(120)).toBe('2 h');
    expect(fmtMinutes(95)).toBe('1 h 35 min');
  });
});

describe('choosing and shortlisting', () => {
  it('choosing sets the plan, the time and the directions mode', () => {
    const opt = transportOptions(rossio, castelo).find((x) => x.kind === 'walk')!;
    const l = chooseTransport(blankLeg(), opt);
    expect(l).toMatchObject({ choice: 'walk', mode: 'Walk', travelMode: 'walking' });
    expect(l.duration).toMatch(/^~\d+ min$/);
  });

  it('switching choice replaces it; clearing it empties the plan', () => {
    const [walk, , taxi] = transportOptions(rossio, castelo);
    let l = chooseTransport(blankLeg(), walk);
    l = chooseTransport(l, taxi);
    expect(l).toMatchObject({ choice: 'taxi', mode: 'Taxi or ride-hail', travelMode: 'driving' });
    expect(clearChoice(l)).toMatchObject({ choice: '', mode: '', duration: '', travelMode: '' });
  });

  it('a plan typed by hand is not wiped by "clear"', () => {
    const typed: Leg = { ...blankLeg(), mode: 'Hotel shuttle', duration: '20 min' };
    expect(clearChoice(typed)).toEqual(typed);
  });

  it('shortlists two or more ways to decide later', () => {
    let l = toggleShortlist(blankLeg(), 'walk');
    l = toggleShortlist(l, 'transit');
    expect(l.shortlist).toEqual(['walk', 'transit']);
    expect(toggleShortlist(l, 'walk').shortlist).toEqual(['transit']);
  });

  it('keeps the choice and shortlist in trip files, dropping unknown ways', () => {
    const raw = structuredClone(demo) as { days: { legs: Record<string, unknown>[] }[] };
    raw.days[1].legs[0].choice = 'walk';
    raw.days[1].legs[0].shortlist = ['walk', 'teleport', 'transit', 'walk'];
    const t = normalizeTrip(raw);
    expect(t.days[1].legs[0].choice).toBe('walk');
    expect(t.days[1].legs[0].shortlist).toEqual(['walk', 'transit']);
  });
});
