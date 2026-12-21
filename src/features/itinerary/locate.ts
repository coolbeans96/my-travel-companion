import type { Day, GeoPin, Stop, Trip } from '../../model/schema';
import { getTrip, updateTrip } from '../../db/trips';
import { coordsFromText, readMapText } from '../../logic/places';
import { geocode, type Near } from '../../ui/geocode';

/** What a stop is looked up by: a pasted link's place name, the search text, or the stop's name. */
export function stopQuery(s: Stop): string {
  const m = readMapText(s.mapQuery);
  return (m.url ? m.name || s.name : s.mapQuery || s.name).trim();
}

/** A stop needs a lookup when it has no pin, or its text changed since an automatic lookup. */
export const needsLookup = (s: Stop) => !s.geo || (!s.geo.manual && s.geo.query !== stopQuery(s));

/** A pasted Google Maps link (or "lat, lng") in the search box pins the stop straight away. */
export function pinFromText(s: Stop): GeoPin | null {
  const c = coordsFromText(s.mapQuery);
  return c ? { ...c, query: stopQuery(s), manual: true } : null;
}

/** Centre of the day's located areas, to steer lookups towards the right city. */
export function dayCentre(trip: Trip, day: Day): Near | undefined {
  const pts = [
    ...day.stops.filter((s) => s.geo).map((s) => s.geo!),
    ...trip.areas.filter((a) => day.areaIds.includes(a.id) && a.lat !== undefined).map((a) => ({ lat: a.lat!, lng: a.lng! })),
  ];
  if (!pts.length) return undefined;
  return { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length };
}

const running = new Set<string>();

/**
 * Look up every stop of a day that needs it, one a second, saving each
 * result as it comes. Returns how many were found and how many weren't.
 */
export async function locateDay(tripId: string, dayId: string): Promise<{ found: number; missed: string[] }> {
  const key = tripId + dayId;
  if (running.has(key)) return { found: 0, missed: [] };
  running.add(key);
  try {
    const trip = await getTrip(tripId);
    const day = trip?.days.find((d) => d.id === dayId);
    if (!trip || !day) return { found: 0, missed: [] };
    const near = dayCentre(trip, day);
    let found = 0;
    const missed: string[] = [];
    for (const s of day.stops.filter(needsLookup)) {
      const q = stopQuery(s);
      // Add the base city when the name alone is vague ("Central Station").
      const withBase = day.base && !q.toLowerCase().includes(day.base.toLowerCase()) ? `${q}, ${day.base}` : q;
      let hit = await geocode(withBase, near);
      if (!hit && withBase !== q) hit = await geocode(q, near);
      if (!hit) {
        missed.push(s.name);
        continue;
      }
      found++;
      await updateTrip(tripId, (t) => {
        const st = t.days.find((d) => d.id === dayId)?.stops.find((x) => x.id === s.id);
        // Skip if it was edited or pinned meanwhile.
        if (st && stopQuery(st) === q && !st.geo?.manual) st.geo = { lat: +hit!.lat.toFixed(6), lng: +hit!.lng.toFixed(6), query: q, manual: false };
      });
    }
    return { found, missed };
  } finally {
    running.delete(key);
  }
}
