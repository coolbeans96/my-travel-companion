import type { Place, PlaceCategory, Trip } from '../model/schema';
import { plain } from './places';

/** The types of place on screen: the four saved categories, and Others. */
export type PlaceKind = PlaceCategory | 'other';

export const KINDS: PlaceKind[] = ['food', 'sight', 'shop', 'stay', 'other'];

export const KIND_LABEL: Record<PlaceKind, string> = {
  food: 'Food and drink',
  sight: 'Sights and activities',
  shop: 'Shopping',
  stay: 'Hotels and transport',
  other: 'Others',
};

/**
 * Others is saved as a sight with this mark in its tags, not as a category of
 * its own: older app versions turn a category they don't know into a sight and
 * send that back to the whole group, but they keep tags as they are.
 */
const OTHER_MARK = 'type:other';
const tagsOf = (tags: string) => tags.split(';').map((x) => x.trim()).filter(Boolean);
const marked = (tags: string) => tagsOf(tags).includes(OTHER_MARK);

export const withoutMark = (tags: string) => (marked(tags) ? tagsOf(tags).filter((x) => x !== OTHER_MARK).join('; ') : tags);

export const kindOf = (p: Pick<Place, 'category' | 'tags'>): PlaceKind => (p.category === 'sight' && marked(p.tags) ? 'other' : p.category);

export function setKind(p: Place, kind: PlaceKind) {
  p.tags = withoutMark(p.tags);
  if (kind === 'other') {
    p.category = 'sight';
    p.tags = [p.tags, OTHER_MARK].filter(Boolean).join('; ');
  } else p.category = kind;
}

/** Area ids by the first day spent in each, then the areas with no day. */
export function areasByDay(trip: Trip): string[] {
  const known = new Set(trip.areas.map((a) => a.id));
  return [...new Set([...trip.days.flatMap((d) => d.areaIds.filter((id) => known.has(id))), ...known])];
}

/** Places whose name, note, tags, list or area contain the text, accents or not. */
export function searchPlaces(trip: Trip, text: string): Place[] {
  const q = plain(text);
  if (!q) return trip.places;
  const areas = new Map(trip.areas.map((a) => [a.id, a.name]));
  return trip.places.filter((p) => plain([p.name, p.note, withoutMark(p.tags), p.list, areas.get(p.areaId) ?? ''].join('\n')).includes(q));
}
