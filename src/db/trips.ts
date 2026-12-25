import { db } from './db';
import type { Attachment, Trip } from '../model/schema';
import { duplicateTrip } from '../model/factory';
import { normalizeTrip } from '../model/validate';
import { newId } from '../model/util';
import { isReadOnly, ReadOnlyError, SaveError } from '../sync/state';

export async function listTrips(): Promise<Trip[]> {
  const all = await db.trips.toArray();
  return all.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
}

export async function getTrip(id: string): Promise<Trip | undefined> {
  return db.trips.get(id);
}

export async function saveTrip(trip: Trip): Promise<void> {
  if (isReadOnly(trip.id)) throw new ReadOnlyError();
  await db.trips.put({ ...trip, updatedAt: Date.now() });
}

/**
 * Read-modify-write in one transaction. `fn` receives a copy it may mutate
 * or replace; return a new trip to replace it.
 */
export async function updateTrip(id: string, fn: (draft: Trip) => Trip | void): Promise<Trip> {
  // A shared trip that's view-only for this phone can't be changed here.
  if (isReadOnly(id)) throw new ReadOnlyError();
  let refused = false; // our own reasons, as opposed to the phone's
  return db.transaction('rw', db.trips, async () => {
    const cur = await db.trips.get(id);
    refused = true;
    if (!cur) throw new Error('Trip not found');
    const draft = structuredClone(cur);
    const next = fn(draft) ?? draft;
    refused = false;
    next.updatedAt = Date.now();
    await db.trips.put(next);
    return next;
    // The phone can refuse to open its storage, the write itself or, at the end, the whole transaction.
  }).catch((e) => { throw refused ? e : new SaveError(e); });
}

export async function deleteTrip(id: string): Promise<void> {
  await db.transaction('rw', db.trips, db.attachments, async () => {
    await db.attachments.where('tripId').equals(id).delete();
    await db.trips.delete(id);
  });
}

/** Ids of every attachment a trip refers to. */
export function referencedAttachmentIds(trip: Trip): string[] {
  return [
    ...(isOwnCover(trip.cover) ? [trip.cover] : []),
    ...trip.bookings.flatMap((b) => b.attachmentIds),
    ...trip.expenses.flatMap((e) => e.receiptIds),
    ...(trip.packing.bags ?? []).flatMap((b) => (b.photoId ? [b.photoId] : [])),
  ];
}

/** A photo the user added (an attachment id), not a bundled drawing or the plain header ('none'). */
export const isOwnCover = (cover: string) => !!cover && cover !== 'none' && !cover.startsWith('builtin:');

/** Replace attachment ids throughout a trip using a map old -> new. */
export function remapAttachmentIds(trip: Trip, map: Map<string, string>): Trip {
  const m = (ids: string[]) => ids.map((i) => map.get(i) ?? i);
  return {
    ...trip,
    cover: map.get(trip.cover) ?? trip.cover,
    bookings: trip.bookings.map((b) => ({ ...b, attachmentIds: m(b.attachmentIds) })),
    expenses: trip.expenses.map((e) => ({ ...e, receiptIds: m(e.receiptIds) })),
    packing: { ...trip.packing, bags: (trip.packing.bags ?? []).map((b) => ({ ...b, photoId: map.get(b.photoId) ?? b.photoId })) },
  };
}

export async function duplicate(id: string, name?: string): Promise<Trip> {
  return db.transaction('rw', db.trips, db.attachments, async () => {
    const src = await db.trips.get(id);
    if (!src) throw new Error('Trip not found');
    let copy = duplicateTrip(src, name ?? `${src.name} (copy)`);
    const atts = await db.attachments.where('tripId').equals(id).toArray();
    const map = new Map<string, string>();
    for (const a of atts) {
      const nid = newId('f');
      map.set(a.id, nid);
      await db.attachments.add({ ...a, id: nid, tripId: copy.id });
    }
    copy = remapAttachmentIds(copy, map);
    await db.trips.add(copy);
    return copy;
  });
}

export async function addTrip(trip: Trip): Promise<Trip> {
  const t = normalizeTrip(trip);
  await db.trips.add(t);
  return t;
}

/* ---------- attachments ---------- */

export async function addAttachment(tripId: string, file: Blob, name: string): Promise<Attachment> {
  const a: Attachment = {
    id: newId('f'),
    tripId,
    name: name.slice(0, 80),
    type: file.type || 'application/octet-stream',
    size: file.size,
    blob: file,
    createdAt: Date.now(),
  };
  await db.attachments.add(a);
  return a;
}

export async function getAttachment(id: string): Promise<Attachment | undefined> {
  return db.attachments.get(id);
}

export async function deleteAttachment(id: string): Promise<void> {
  await db.attachments.delete(id);
}

/** Remove stored files the trip no longer refers to. */
export async function pruneAttachments(trip: Trip): Promise<number> {
  const used = new Set(referencedAttachmentIds(trip));
  const orphans = (await db.attachments.where('tripId').equals(trip.id).primaryKeys()).filter((k) => !used.has(k));
  await db.attachments.bulkDelete(orphans);
  return orphans.length;
}
