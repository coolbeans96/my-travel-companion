import type { Day, Place, PlaceCategory, Stop, Trip } from '../model/schema';
import { localToday } from '../model/util';

export const mapUrl = (q: string) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);

export const dirUrl = (from: string, to: string, mode: string) =>
  'https://www.google.com/maps/dir/?api=1&origin=' +
  encodeURIComponent(from) +
  '&destination=' +
  encodeURIComponent(to) +
  (mode ? '&travelmode=' + mode : '');

/** Link to open a stop in Google Maps: its pasted link, else a search. */
export const stopUrl = (s: Stop) =>
  /^https?:\/\//i.test(s.mapQuery) ? s.mapQuery : mapUrl(s.mapQuery || s.name);

/** What to give Google directions: exact coordinates when known, else the search text. */
export const stopTarget = (s: Stop) =>
  s.geo ? `${s.geo.lat},${s.geo.lng}` : /^https?:\/\//i.test(s.mapQuery) ? s.name : s.mapQuery || s.name;

/** 0-based index of today's date in the trip, or -1. */
export function todayIndex(trip: Trip, today = localToday()): number {
  return trip.days.findIndex((d) => d.date === today);
}

/** "3 nights Lisbon, 2 nights Porto" */
export function nightsSummary(trip: Trip): string {
  const out: [string, number][] = [];
  for (const d of trip.days) {
    if (!d.stay || !d.base) continue;
    const last = out[out.length - 1];
    if (last && last[0] === d.base) last[1]++;
    else out.push([d.base, 1]);
  }
  return out.map(([b, n]) => `${n} night${n === 1 ? '' : 's'} ${b}`).join(', ');
}

export const CATEGORY_LABEL: Record<PlaceCategory, string> = {
  food: 'Food and drink',
  sight: 'Sights and activities',
  shop: 'Shopping',
  stay: 'Hotels and transport',
};

/** Saved places in a day's areas, nearest-listed area first. */
export function placesNear(trip: Trip, day: Day, cat: PlaceCategory): Place[] {
  return trip.places
    .filter((p) => p.category === cat && p.areaId && day.areaIds.includes(p.areaId))
    .sort((a, b) => day.areaIds.indexOf(a.areaId) - day.areaIds.indexOf(b.areaId) || a.name.localeCompare(b.name));
}

export function shoppingNear(trip: Trip, day: Day) {
  return trip.shopping.items.filter((i) => !i.done && i.areaIds.some((a) => day.areaIds.includes(a)));
}

export function areaName(trip: Trip, id: string): string {
  return trip.areas.find((a) => a.id === id)?.name ?? '';
}

/** Maps link for a place: its saved URL, or a search by name and area. */
export function placeUrl(trip: Trip, p: Place): string {
  if (p.url) return p.url;
  const area = areaName(trip, p.areaId).split(':')[0];
  return mapUrl(p.name + (area ? ' ' + area : ''));
}
