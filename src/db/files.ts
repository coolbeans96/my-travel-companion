import type JSZip from 'jszip';
import { db, setMeta } from './db';
import { referencedAttachmentIds, remapAttachmentIds } from './trips';
import type { Trip } from '../model/schema';
import { TripFileError, normalizeTrip, parseTripFile, toTripFile } from '../model/validate';
import { newId, slugify } from '../model/util';

export interface ImportedAttachment {
  id: string;
  name: string;
  type: string;
  blob: Blob;
}

export interface ParsedImport {
  trip: Trip;
  attachments: ImportedAttachment[];
}

export type ImportMode = 'new' | 'replace' | 'copy';

/** Loaded only when a zip is made or opened, to keep the first load small. */
const loadZip = async () => (await import('jszip')).default;

const ZIP_TRIP = 'trip.json';
const ZIP_INDEX = 'attachments.json';

export function exportFileName(trip: Trip, ext: 'json' | 'zip' | 'txt'): string {
  return `${slugify(trip.name)}-${trip.startDate}.${ext === 'txt' ? 'txt' : 'trip.' + ext}`;
}

export function tripToJson(trip: Trip): string {
  return JSON.stringify(toTripFile(trip), null, 2);
}

/** A .zip holding trip.json plus every ticket and receipt file. */
export async function tripToZip(trip: Trip): Promise<Blob> {
  const zip = new (await loadZip())();
  zip.file(ZIP_TRIP, tripToJson(trip));
  const ids = new Set(referencedAttachmentIds(trip));
  const atts = (await db.attachments.where('tripId').equals(trip.id).toArray()).filter((a) => ids.has(a.id));
  zip.file(ZIP_INDEX, JSON.stringify(atts.map(({ id, name, type }) => ({ id, name, type })), null, 2));
  for (const a of atts) zip.file(`attachments/${a.id}`, new Uint8Array(await a.blob.arrayBuffer()));
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return new Blob([bytes as BlobPart], { type: 'application/zip' });
}

export async function markExported(tripId: string) {
  await setMeta(`exported:${tripId}`, Date.now());
}

async function isZip(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b; // "PK"
}

/** Read a .json or .zip file chosen by the user. Throws TripFileError. */
export async function readImportFile(file: Blob): Promise<ParsedImport> {
  if (file.size > 200 * 1024 * 1024) throw new TripFileError('That file is too big (over 200 MB).');
  if (!(await isZip(file))) return { trip: parseTripFile(await file.text()), attachments: [] };

  let zip: JSZip;
  try {
    zip = await (await loadZip()).loadAsync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new TripFileError('This zip file couldn’t be opened.');
  }
  const tj = zip.file(ZIP_TRIP);
  if (!tj) throw new TripFileError('This zip doesn’t contain a trip.json file.');
  const trip = parseTripFile(await tj.async('string'));
  let index: { id: string; name: string; type: string }[] = [];
  try {
    const ij = zip.file(ZIP_INDEX);
    if (ij) index = JSON.parse(await ij.async('string'));
  } catch {
    index = [];
  }
  const wanted = new Set(referencedAttachmentIds(trip));
  const attachments: ImportedAttachment[] = [];
  for (const meta of Array.isArray(index) ? index : []) {
    if (typeof meta?.id !== 'string' || !wanted.has(meta.id)) continue;
    const f = zip.file(`attachments/${meta.id}`);
    if (!f) continue;
    const type = typeof meta.type === 'string' ? meta.type : 'application/octet-stream';
    attachments.push({ id: meta.id, name: String(meta.name || 'file'), type, blob: new Blob([(await f.async('uint8array')) as BlobPart], { type }) });
  }
  return { trip, attachments };
}

/** The trip already on this device with the same id, if any. */
export async function findExisting(trip: Trip): Promise<Trip | undefined> {
  return db.trips.get(trip.id);
}

/**
 * Save an imported trip.
 * - new: the id is unused on this device.
 * - replace: overwrite the trip with the same id. Its stored files are kept
 *   if the imported trip still refers to them (so a JSON-only file from a
 *   travel partner doesn't wipe your ticket photos).
 * - copy: keep both; the import gets new trip and file ids.
 */
export async function saveImport(parsed: ParsedImport, mode: ImportMode): Promise<Trip> {
  let trip = normalizeTrip(parsed.trip);
  let atts = parsed.attachments;

  if (mode === 'copy') {
    // A file without photos still points at the ones on this phone: the copy
    // gets its own, so deleting one trip's never touches the other's.
    const inFile = new Set(atts.map((a) => a.id));
    const here = await db.attachments.bulkGet(referencedAttachmentIds(trip).filter((id) => !inFile.has(id)));
    atts = [...atts, ...here.flatMap((a) => (a ? [{ id: a.id, name: a.name, type: a.type, blob: a.blob }] : []))];
    const map = new Map(atts.map((a) => [a.id, newId('f')]));
    trip = remapAttachmentIds({ ...trip, id: newId('trip'), name: `${trip.name} (imported)` }, map);
    atts = atts.map((a) => ({ ...a, id: map.get(a.id)! }));
  }
  trip.updatedAt = Date.now();

  return db.transaction('rw', db.trips, db.attachments, async () => {
    const existing = await db.trips.get(trip.id);
    if (existing && mode === 'new') throw new TripFileError('A trip with this id is already on this device.');
    if (existing && mode === 'replace') {
      const used = new Set(referencedAttachmentIds(trip));
      const incoming = new Set(atts.map((a) => a.id));
      const old = await db.attachments.where('tripId').equals(trip.id).primaryKeys();
      await db.attachments.bulkDelete(old.filter((k) => !used.has(k) || incoming.has(k)));
    }
    for (const a of atts) {
      // Never overwrite a file that belongs to a different trip.
      const clash = await db.attachments.get(a.id);
      if (clash && clash.tripId !== trip.id) continue;
      await db.attachments.put({ id: a.id, tripId: trip.id, name: a.name, type: a.type, size: a.blob.size, blob: a.blob, createdAt: Date.now() });
    }
    await db.trips.put(trip);
    return trip;
  });
}
