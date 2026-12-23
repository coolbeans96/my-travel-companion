import { describe, expect, it } from 'vitest';
import { nearTrip, tripPoints } from '../src/features/itinerary/locate';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';

describe('stop lookups stay near the trip', () => {
  const known = tripPoints(normalizeTrip(demo));
  it('knows where the trip is', () => {
    expect(known.length).toBeGreaterThan(0);
  });
  it('accepts a result in the same region and rejects one on another continent', () => {
    expect(nearTrip({ lat: 38.72, lng: -9.14 }, known)).toBe(true); // Lisbon
    expect(nearTrip({ lat: -12.05, lng: -77.04 }, known)).toBe(false); // Lima
  });
  it('accepts anything while nothing is on the map yet', () => {
    expect(nearTrip({ lat: -12.05, lng: -77.04 }, [])).toBe(true);
  });
});
