import { useMemo } from 'preact/hooks';
import type { Trip } from '../../model/schema';
import type { DayView } from '../../logic/dayswap';
import { tripHref } from '../../router';
import { TripMap } from '../../ui/map/TripMap';
import type { MapPoint } from '../../ui/map/types';

interface Stretch {
  base: string;
  from: number;
  to: number;
  pts: { lat: number; lng: number }[];
}

/**
 * One pin per stretch of days spent in the same base, placed at the middle
 * of that stretch's located stops (or its areas), joined in trip order.
 */
export function baseStretches(trip: Trip, views: DayView[]): Stretch[] {
  const out: Stretch[] = [];
  for (const v of views) {
    const d = v.content;
    const base = d.base.trim() || 'No base set';
    const pts = d.stops.filter((s) => s.geo).map((s) => s.geo!);
    const areaPts = trip.areas.filter((a) => d.areaIds.includes(a.id) && a.lat !== undefined).map((a) => ({ lat: a.lat!, lng: a.lng! }));
    const last = out[out.length - 1];
    if (last && last.base === base) {
      last.to = v.slot;
      last.pts.push(...(pts.length ? pts : areaPts));
    } else out.push({ base, from: v.slot, to: v.slot, pts: pts.length ? pts : areaPts });
  }
  return out;
}

/** Middle of the points, ignoring far-off ones (an airport stop on a city day). */
function centre(pts: { lat: number; lng: number }[]) {
  const med = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  return { lat: med(pts.map((p) => p.lat)), lng: med(pts.map((p) => p.lng)) };
}

export function OverviewMap({ trip, views }: { trip: Trip; views: DayView[] }) {
  const points = useMemo<MapPoint[]>(
    () =>
      baseStretches(trip, views)
        .filter((s) => s.pts.length)
        .map((s, i) => {
          const c = centre(s.pts);
          const days = s.from === s.to ? `Day ${s.from + 1}` : `Days ${s.from + 1}–${s.to + 1}`;
          return {
            id: `${s.base}-${i}`,
            ...c,
            kind: 'base',
            badge: String(s.from + 1),
            title: s.base,
            subtitle: days,
            links: [{ label: `Open Day ${s.from + 1}`, href: tripHref(trip.id, 'itinerary', String(s.from + 1)) }],
          };
        }),
    [trip, views],
  );
  if (!points.length) return null;
  return (
    <>
      <TripMap points={points} line label="Map of where you stay each part of the trip" height={300} />
      <p class="mapkey">Pins show where each stretch of the trip is based, numbered by the day it starts.</p>
    </>
  );
}
