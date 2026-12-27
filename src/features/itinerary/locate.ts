import type { Day, GeoPin, Stop, Trip } from '../../model/schema';
import { getTrip, updateTrip } from '../../db/trips';
import { coordsFromText, readMapText } from '../../logic/places';
import { geocode, type Near } from '../../ui/geocode';
import { offerPins, type LatLng } from '../../ui/pins';
import { toast } from '../../ui/dialogs';
import { distanceKm } from '../../logic/transport';
import type { ShareHint } from '../../logic/stopLink';

/** By stop id: the name and address in a share that was just pasted. */
export type ShareHints = Record<string, ShareHint | null | undefined>;

/** A name lookup only counts if it lands this close to somewhere already on the trip. */
export const NEAR_TRIP_KM = 150;

/** Places already on the map for this trip: located areas and pinned stops. */
export function tripPoints(trip: Trip): Near[] {
  return [
    ...trip.areas.filter((a) => a.lat !== undefined && a.lng !== undefined).map((a) => ({ lat: a.lat!, lng: a.lng! })),
    ...trip.days.flatMap((d) => d.stops.filter((s) => s.geo).map((s) => ({ lat: s.geo!.lat, lng: s.geo!.lng }))),
  ];
}

/**
 * Whether a lookup result is believable: near a place already on the trip.
 * A trip with nothing on the map yet accepts anything.
 */
export function nearTrip(hit: Near, known: Near[]): boolean {
  return !known.length || known.some((k) => distanceKm(k, hit) <= NEAR_TRIP_KM);
}

/** What a stop is looked up by: a pasted link's place name, the search text, or the stop's name. */
export function stopQuery(s: Stop): string {
  const m = readMapText(s.mapQuery);
  return (m.url ? m.name || s.name : s.mapQuery || s.name).trim();
}

/** A stop needs a lookup when it has no pin, or its text changed since an automatic lookup. */
export const needsLookup = (s: Stop) => !s.geo || (!s.geo.manual && s.geo.query !== stopQuery(s));

/**
 * Renaming a stop that has a link: its pin belongs to the link, so it stays
 * instead of being looked up again by the new name.
 */
export function keepLinkPin(s: Stop, was: Pick<Stop, 'name' | 'mapQuery' | 'geo'> | undefined | null): Stop {
  if (!was?.geo || s.geo !== was.geo || s.mapQuery !== was.mapQuery || !readMapText(s.mapQuery).url || needsLookup({ ...s, name: was.name })) return s;
  return { ...s, geo: { ...s.geo, query: stopQuery(s) } };
}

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
/** Asked for while the same day was already being looked up: done in the same run. */
const waiting = new Map<string, ShareHints>();

/**
 * Look up every stop of a day that needs it, one a second, saving each
 * result as it comes. Returns how many were found and how many weren't.
 * A pasted share's street address goes first, then the name in it.
 */
export async function locateDay(tripId: string, dayId: string, hints: ShareHints = {}): Promise<{ found: number; missed: string[]; missedIds: string[] }> {
  const key = tripId + dayId;
  if (running.has(key)) {
    waiting.set(key, { ...waiting.get(key), ...hints });
    return { found: 0, missed: [], missedIds: [] };
  }
  running.add(key);
  const tried = new Set<string>();
  const once = async () => {
    const trip = await getTrip(tripId);
    const day = trip?.days.find((d) => d.id === dayId);
    if (!trip || !day) return { found: 0, missed: [], missedIds: [] };
    const near = dayCentre(trip, day);
    // "Free and easy" once matched a town on another continent: only trust results near the trip.
    const known = tripPoints(trip);
    let found = 0;
    const missed: string[] = [];
    const missedIds: string[] = [];
    for (const s of day.stops.filter(needsLookup)) {
      const as = [s.id, s.name, s.mapQuery].join('\n');
      if (tried.has(as)) continue;
      tried.add(as);
      const q = stopQuery(s);
      // Add the base city when the name alone is vague ("Central Station").
      const withBase = day.base && !q.toLowerCase().includes(day.base.toLowerCase()) ? `${q}, ${day.base}` : q;
      const look = async (text: string) => {
        const h = await geocode(text, near, known.length > 0);
        return h && nearTrip(h, known) ? h : null;
      };
      const hint = hints[s.id];
      const tries = [...new Set([hint?.address, hint?.name, withBase, q])].filter((x): x is string => !!x);
      let hit: Awaited<ReturnType<typeof look>> = null;
      for (const text of tries) if ((hit = await look(text))) break;
      if (!hit) {
        missed.push(s.name);
        missedIds.push(s.id);
        continue;
      }
      found++;
      await updateTrip(tripId, (t) => {
        const st = t.days.find((d) => d.id === dayId)?.stops.find((x) => x.id === s.id);
        // Skip if it was edited or pinned meanwhile.
        if (st && st.mapQuery === s.mapQuery && stopQuery(st) === q && !st.geo?.manual) st.geo = { lat: +hit!.lat.toFixed(6), lng: +hit!.lng.toFixed(6), query: q, manual: false };
      });
    }
    return { found, missed, missedIds };
  };
  try {
    const all = await once();
    while (waiting.has(key)) {
      hints = { ...hints, ...waiting.get(key) };
      waiting.delete(key);
      const more = await once();
      all.found += more.found;
      all.missed.push(...more.missed);
      all.missedIds = [...new Set([...all.missedIds, ...more.missedIds])];
    }
    return all;
  } finally {
    waiting.delete(key);
    running.delete(key);
  }
}

/** Pin a stop by hand. Its link and name stay as they are. */
export async function pinStop(tripId: string, dayId: string, stopId: string, c: LatLng) {
  await updateTrip(tripId, (t) => {
    const s = t.days.find((d) => d.id === dayId)?.stops.find((x) => x.id === stopId);
    if (s) s.geo = { lat: c.lat, lng: c.lng, query: stopQuery(s), manual: true };
  });
}

/** Search text for Google Maps: the stop's name, with the day's base city when that helps. */
const stopSearch = (s: Stop, day: Day | undefined) =>
  day?.base && !s.name.toLowerCase().includes(day.base.toLowerCase()) ? `${s.name}, ${day.base}` : s.name;

/** After stops weren't found by name: say so, and offer to pin them by hand. */
export async function offerStopPins(tripId: string, dayId: string, stopIds: string[]) {
  const trip = await getTrip(tripId);
  const day = trip?.days.find((d) => d.id === dayId);
  const stops = (day?.stops ?? []).filter((s) => stopIds.includes(s.id) && !s.geo);
  const added = await offerPins(stops.map((s) => ({ name: s.name, search: stopSearch(s, day), save: (c) => pinStop(tripId, dayId, s.id, c) })));
  if (added) toast(added === 1 ? 'Pin added' : `${added} pins added`);
}

/** Look up a day's new stops in the background, then prompt for any not found. */
export function locateAndOffer(tripId: string, dayId: string, hints?: ShareHints) {
  if (!navigator.onLine) return;
  locateDay(tripId, dayId, hints)
    .then(({ found, missedIds }) => {
      if (missedIds.length) return offerStopPins(tripId, dayId, missedIds);
      if (found) toast(found === 1 ? 'Added to the map' : `${found} stops added to the map`);
    })
    .catch(() => toast('Couldn’t reach OpenStreetMap to place stops on the map.'));
}
