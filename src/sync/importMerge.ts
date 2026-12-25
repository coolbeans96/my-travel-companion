/**
 * Importing a file into a trip that is shared: merge, don't overwrite.
 *
 * When a shared trip is exported, this phone keeps a snapshot of it. When the
 * file comes back (say after Claude edited it), the snapshot shows exactly what
 * the file changed, so changes other people made in the meantime are kept.
 * Without a snapshot, the file wins wherever it differs from the trip now.
 */
import type { Trip } from '../model/schema';
import { getMeta, setMeta } from '../db/db';
import { deepEqual, merge3 } from './merge';
import { joinTrip, splitTrip, type Sections } from './model';
import { getShare, snapKey } from './state';

interface Snapshot { updatedAt: number; sections: Sections }
const KEEP = 3;

/** Call after exporting a trip. Does nothing if it isn't shared. */
export async function rememberExport(trip: Trip) {
  const s = await getShare(trip.id);
  if (!s || s.ended) return;
  const list = (await getMeta<Snapshot[]>(snapKey(trip.id))) ?? [];
  const next = [{ updatedAt: trip.updatedAt, sections: splitTrip(trip) }, ...list.filter((x) => x.updatedAt !== trip.updatedAt)].slice(0, KEEP);
  await setMeta(snapKey(trip.id), next);
}

export async function findSnapshot(tripId: string, updatedAt: number): Promise<Sections | null> {
  const list = (await getMeta<Snapshot[]>(snapKey(tripId))) ?? [];
  return list.find((x) => x.updatedAt === updatedAt)?.sections ?? null;
}

/**
 * True when the file is exactly what this phone exported: a backup, not an
 * edited trip. Merging it would find no changes and bring nothing back.
 */
export function isUnchangedBackup(file: Trip, snapshot: Sections | null): boolean {
  if (!snapshot) return false;
  const was = splitTrip(joinTrip(file.id, snapshot));
  const is = splitTrip(file);
  return [...new Set([...Object.keys(was), ...Object.keys(is)])].every((k) => deepEqual(parse(was[k]), parse(is[k])));
}

/** The trip as it should be after taking in the file's changes. */
export function mergeIntoShared(current: Trip, file: Trip, snapshot: Sections | null): Trip {
  const now = splitTrip(current);
  const theirs = splitTrip({ ...file, id: current.id });
  const base = snapshot ?? now;
  const out: Sections = {};
  for (const k of new Set([...Object.keys(now), ...Object.keys(theirs)])) {
    out[k] = JSON.stringify(merge3(parse(base[k]), parse(theirs[k]), parse(now[k])));
  }
  return joinTrip(current.id, out, current);
}

const parse = (s: string | undefined) => (s === undefined ? undefined : JSON.parse(s));
