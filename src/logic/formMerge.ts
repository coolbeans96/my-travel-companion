import type { Day, Leg, Traveller, Trip } from '../model/schema';
import { makeTraveller, removeTraveller, travellerInUse } from '../model/factory';
import { deepEqual, merge3 } from '../sync/merge';
import { blankLeg } from './stops';

/**
 * Saving a form that was open while the trip changed underneath it (someone
 * else in a shared trip, or another tab). Only what was changed in the form is
 * applied; everything else keeps its newest value.
 */

/** `opened`: the day when the form opened. `mine`: the form now. `now`: the day as saved. */
export function mergeDay(opened: Day, mine: Day, now: Day): Day {
  if (deepEqual(opened, now)) return mine;
  const merged = merge3(opened, mine, now) as Day;
  // A stop taken out in the form stays out, even if it got its map pin or a tick meanwhile.
  const kept = new Set(mine.stops.map((s) => s.id));
  const gone = new Set(opened.stops.map((s) => s.id).filter((id) => !kept.has(id)));
  const day = { ...merged, stops: merged.stops.filter((s) => !gone.has(s.id)) };
  // Travel details belong to a pair of neighbouring stops, so they're matched
  // by pair, not by position. A pair nobody had before starts blank.
  const [o, m, n] = [pairs(opened), pairs(mine), pairs(now)];
  const legs = day.stops.slice(0, -1).map((s, i): Leg => {
    const k = pair(s.id, day.stops[i + 1].id);
    const [a, b] = [m.get(k), n.get(k)];
    if (a && b) return merge3(o.get(k), a, b) as Leg;
    return a ?? b ?? blankLeg();
  });
  return { ...day, legs };
}

const pair = (from: string, to: string) => `${from}>${to}`;
const pairs = (d: Day) => new Map(d.stops.slice(0, -1).map((s, i) => [pair(s.id, d.stops[i + 1].id), d.legs[i] ?? blankLeg()]));

/** A form field: what was typed, or the newest value if it wasn't touched. */
export const fieldNow = <T>(opened: T, mine: T, now: T): T => (deepEqual(opened, mine) ? now : mine);

export interface PersonDraft { id?: string; name: string; short: string }

/** People taken out in the form (or left without a name) who are on an expense, so can't go. */
export function blockedRemovals(opened: PersonDraft[], mine: PersonDraft[], trip: Trip): Traveller[] {
  const out = new Set(removedIds(opened, mine));
  return trip.travellers.filter((t) => out.has(t.id) && travellerInUse(trip, t.id));
}

const removedIds = (opened: PersonDraft[], mine: PersonDraft[]) =>
  opened.flatMap((p) => (p.id && !mine.some((x) => x.id === p.id) ? [p.id] : []));

/** Apply the traveller list from the form: people others added stay, people others removed stay gone. */
export function applyPeople(trip: Trip, opened: PersonDraft[], mine: PersonDraft[]): Trip {
  const gone = new Set(removedIds(opened, mine).filter((id) => !travellerInUse(trip, id)));
  let t = trip;
  for (const id of gone) t = removeTraveller(t, id);
  const tidy = (p: PersonDraft) => ({ name: p.name.trim().slice(0, 40), short: (p.short.trim() || p.name.trim()).slice(0, 3) });
  const travellers = t.travellers.map((x): Traveller => {
    const p = mine.find((d) => d.id === x.id);
    const was = opened.find((d) => d.id === x.id);
    if (!p || !was) return x;
    const v = tidy(p);
    return { ...x, name: p.name === was.name ? x.name : v.name, short: p.short === was.short ? x.short : v.short };
  });
  const added = mine.filter((p) => !p.id).map((p) => ({ ...makeTraveller(p.name), ...tidy(p) }));
  return { ...t, travellers: [...travellers, ...added] };
}
