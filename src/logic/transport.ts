/**
 * Ways to get between two stops, with rough journey times.
 *
 * Times are estimates from the straight-line distance between the stops'
 * map positions (with an allowance for streets not being straight, and for
 * waiting or parking). Real times, trains and buses included, are one tap
 * away in Google Maps.
 */
import type { GeoPin, Leg, Stop, TransportKind, TravelMode } from '../model/schema';

interface Kind {
  label: string;
  icon: string;
  travelMode: TravelMode;
  /** km/h in town, and between towns (over 15 km). */
  speed: [number, number];
  /** Extra minutes: waiting, walking to the station, parking. */
  extra: number;
  /** Not offered beyond this distance (km). */
  maxKm: number;
}

export const KINDS: Record<TransportKind, Kind> = {
  walk: { label: 'Walk', icon: '🚶', travelMode: 'walking', speed: [4.8, 4.8], extra: 0, maxKm: 6 },
  transit: { label: 'Public transport', icon: '🚆', travelMode: 'transit', speed: [20, 45], extra: 10, maxKm: Infinity },
  taxi: { label: 'Taxi or ride-hail', icon: '🚕', travelMode: 'driving', speed: [24, 60], extra: 5, maxKm: Infinity },
  drive: { label: 'Drive', icon: '🚗', travelMode: 'driving', speed: [26, 65], extra: 8, maxKm: Infinity },
  cycle: { label: 'Cycle', icon: '🚲', travelMode: 'bicycling', speed: [14, 16], extra: 0, maxKm: 25 },
};
export const KIND_ORDER: TransportKind[] = ['walk', 'transit', 'taxi', 'drive', 'cycle'];

/** Straight-line distance in km. */
export function distanceKm(a: Pick<GeoPin, 'lat' | 'lng'>, b: Pick<GeoPin, 'lat' | 'lng'>): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Rough minutes for a journey of `km` (straight line). */
export function estimateMinutes(kind: TransportKind, km: number): number {
  const k = KINDS[kind];
  const road = km * (km < 2 ? 1.3 : 1.25);
  const speed = km > 15 ? k.speed[1] : k.speed[0];
  const min = (road / speed) * 60 + k.extra;
  const step = min < 15 ? 1 : min < 60 ? 5 : 10;
  return Math.max(1, Math.round(min / step) * step);
}

export interface TransportOption {
  kind: TransportKind;
  minutes: number | null;
  km: number | null;
}

/**
 * The ways offered between two stops, always in the same order. Walking and
 * cycling are left out when it's too far. Without map positions for both
 * stops there are no times, but every way is still offered.
 */
export function transportOptions(from: Stop, to: Stop): TransportOption[] {
  const km = from.geo && to.geo ? distanceKm(from.geo, to.geo) : null;
  return KIND_ORDER.filter((k) => km === null || km <= KINDS[k].maxKm).map((kind) => ({
    kind,
    km,
    minutes: km === null ? null : estimateMinutes(kind, km),
  }));
}

export function fmtMinutes(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function fmtKm(km: number): string {
  return km < 1 ? `${Math.round(km * 1000 / 50) * 50} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/** Choose a way: it becomes this journey's plan (label, time, directions). */
export function chooseTransport(leg: Leg, opt: TransportOption): Leg {
  const k = KINDS[opt.kind];
  return {
    ...leg,
    choice: opt.kind,
    mode: k.label,
    duration: opt.minutes !== null ? `~${fmtMinutes(opt.minutes)}` : leg.choice ? '' : leg.duration,
    travelMode: k.travelMode,
  };
}

/** Undo a choice made here (typed-in plans are left alone). */
export function clearChoice(leg: Leg): Leg {
  if (!leg.choice) return leg;
  return { ...leg, choice: '', mode: '', duration: '', travelMode: '' };
}

export function toggleShortlist(leg: Leg, kind: TransportKind): Leg {
  const list = leg.shortlist ?? [];
  return { ...leg, shortlist: list.includes(kind) ? list.filter((k) => k !== kind) : [...list, kind] };
}

const NAMED: [RegExp, TransportKind][] = [
  [/\b(walk|walking|on foot)\b/i, 'walk'],
  [/\b(taxi|cab|uber|grab|ride-?hail)\b/i, 'taxi'],
  [/\b(cycle|cycling|bike|bicycle)\b/i, 'cycle'],
  [/\b(drive|driving|car|rental car|hire car)\b/i, 'drive'],
  [/\b(bus|shuttle|coach|train|rail|jr|subway|metro|tram|streetcar|ferry|monorail|transit|limited express|rapid)\b/i, 'transit'],
];

/** The way a leg's "How" text names (Walk, Bus, Taxi…), or '' when it names none or several. */
export function kindFromText(text: string): TransportKind | '' {
  const found = new Set(NAMED.filter(([re]) => re.test(text)).map(([, k]) => k));
  return found.size === 1 ? [...found][0] : '';
}

/** A leg's icon kind: what its "How" text says, or else the way picked for it. */
export function legKind(l: Pick<Leg, 'mode' | 'choice'>): TransportKind | '' {
  return kindFromText(l.mode) || l.choice;
}
