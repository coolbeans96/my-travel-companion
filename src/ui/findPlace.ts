import type { Trip } from '../model/schema';
import { tripCentre } from '../logic/places';
import { geocode, type GeoHit } from './geocode';

/**
 * Look a place up near the trip: by its shared street address if there is
 * one, then by name as given, without a leading "The", and with the trip's
 * first city added.
 * Each try is one request (the lookup service allows one a second).
 */
export async function findPlace(trip: Trip, q: string, address = ''): Promise<GeoHit | null> {
  const near = tripCentre(trip);
  const city = trip.areas[0]?.name.split(':')[0].trim() ?? '';
  const bare = q.replace(/^the\s+/i, '');
  // A shared street address pins the right branch, so it goes first.
  const tries = [...new Set([address, q, bare, city && bare && !q.toLowerCase().includes(city.toLowerCase()) ? `${bare}, ${city}` : ''])].filter(Boolean);
  for (const t of tries) {
    const hit = await geocode(t, near);
    if (hit) return hit;
  }
  return null;
}
