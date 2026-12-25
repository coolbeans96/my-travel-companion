import { db } from '../../db/db';
import { deleteTrip, duplicate, referencedAttachmentIds, updateTrip } from '../../db/trips';
import { exportFileName, findExisting, markExported, readImportFile, saveImport, tripToJson, tripToZip } from '../../db/files';
import type { Trip } from '../../model/schema';
import { TripFileError, normalizeTrip } from '../../model/validate';
import { ask, confirmDialog, promptText, toast } from '../../ui/dialogs';
import { pickFile, shareOrDownload } from '../../ui/files';
import { go, tripHref } from '../../router';
import demo from '../../model/demo-trip.json';
import { moveTrip } from '../../model/factory';
import { addDays, localToday } from '../../model/util';
import { fitDayToNow, shiftStops } from '../../logic/stops';
import { nowMinutes } from '../../logic/today';
import { beforeRemove, engine, getShare, shareMetaKeys } from '../../sync/state';
import { findSnapshot, isUnchangedBackup, mergeIntoShared, rememberExport } from '../../sync/importMerge';

export const isDemo = (t: Trip) => t.id.startsWith((demo as { id: string }).id);

/**
 * Demo only: make Day 1 today and slide its times so the next stop is about
 * 20 minutes away, so the Today screen can be tried at any time of day.
 */
export async function startDemoNow(trip: Trip) {
  await updateTrip(trip.id, (t) => {
    const moved = moveTrip(t, localToday());
    const d0 = moved.days[0];
    if (d0) moved.days[0] = shiftStops(d0, 0, fitDayToNow(d0, nowMinutes()));
    return moved;
  });
  toast('Day 1 is now, so you can try Today');
  go(tripHref(trip.id, 'today'));
}

export async function exportTrip(trip: Trip) {
  const photos = referencedAttachmentIds(trip).length;
  let withPhotos = false;
  if (photos) {
    const r = await ask(
      'Export trip',
      <p>This trip has {photos} ticket or receipt photo{photos === 1 ? '' : 's'}. A .zip includes them; a .json file is smaller and easy to send.</p>,
      [
        { label: 'Cancel', value: null, kind: 'ghost' },
        { label: 'JSON only', value: 'json', kind: 'ghost' },
        { label: 'Zip with photos', value: 'zip', kind: 'primary' },
      ],
    );
    if (!r) return;
    withPhotos = r === 'zip';
  }
  const blob = withPhotos
    ? await tripToZip(trip)
    : new Blob([tripToJson(trip)], { type: 'application/json' });
  const saved = await shareOrDownload(blob, exportFileName(trip, withPhotos ? 'zip' : 'json'));
  if (!saved) return toast('Export cancelled: no backup was saved');
  await markExported(trip.id);
  await rememberExport(trip);
  toast('Trip exported');
}

export async function importTrip() {
  const file = await pickFile('.json,.zip,application/json,application/zip');
  if (!file) return;
  try {
    const parsed = await readImportFile(file);
    const existing = await findExisting(parsed.trip);
    let mode: 'new' | 'replace' | 'copy' = 'new';
    const share = existing ? await getShare(existing.id) : undefined;
    if (existing && share && !share.ended) {
      const snapshot = await findSnapshot(existing.id, parsed.trip.updatedAt);
      const canEdit = share.role !== 'viewer';
      const backup = isUnchangedBackup(parsed.trip, snapshot);
      const r = await ask(
        backup ? 'This is a backup of a shared trip' : 'This trip is shared',
        <>
          <p>“{existing.name}” is shared with your travel group.</p>
          {canEdit && backup ? (
            <>
              <p><b>Keep both</b> opens the backup as a separate trip, only on this phone. Nothing changes for the others.</p>
              <p>
                <b>Restore for everyone</b> puts the shared trip back exactly as it was in the backup. Anything the group
                added or changed since then is lost, expenses included.
              </p>
            </>
          ) : canEdit ? (
            <p>
              <b>Update the shared trip</b> adds the file’s changes for everyone.{' '}
              {snapshot
                ? 'Changes others made since you exported it are kept.'
                : 'This file wasn’t exported from this phone, so where it differs from the trip now, the file’s version is used.'}
            </p>
          ) : (
            <p>It’s view-only for you, so the file can only be added as a separate copy.</p>
          )}
        </>,
        [
          { label: 'Cancel', value: null, kind: 'ghost' },
          { label: 'Keep both', value: 'copy', kind: backup ? 'primary' : 'ghost' },
          ...(canEdit
            ? [backup
                ? { label: 'Restore for everyone', value: 'update', kind: 'danger' as const }
                : { label: 'Update the shared trip', value: 'update', kind: 'primary' as const }]
            : []),
        ],
      );
      if (!r) return;
      if (r === 'update') {
        const t = await saveImport({ ...parsed, trip: mergeIntoShared(existing, parsed.trip, backup ? null : snapshot) }, 'replace');
        (await engine()).syncNow(t.id);
        toast(backup ? `Restored “${t.name}” for everyone` : `Updated “${t.name}” for everyone`);
        go(tripHref(t.id));
        return;
      }
      mode = 'copy';
    } else if (existing) {
      const r = await ask(
        'This trip is already here',
        <p>
          “{existing.name}” is already on this device. Replace it with the file, or keep both?
          {' '}Replacing overwrites its itinerary, bookings and expenses.
        </p>,
        [
          { label: 'Cancel', value: null, kind: 'ghost' },
          { label: 'Keep both', value: 'copy', kind: 'ghost' },
          { label: 'Replace', value: 'replace', kind: 'danger' },
        ],
      );
      if (!r) return;
      mode = r as 'copy' | 'replace';
    }
    const t = await saveImport(parsed, mode);
    toast(`Imported “${t.name}”`);
    go(tripHref(t.id));
  } catch (e) {
    const msg = e instanceof TripFileError ? e.message : 'Something went wrong reading that file.';
    if (!(e instanceof TripFileError)) console.error(e);
    await ask('Couldn’t import', <p>{msg}</p>, [{ label: 'OK', value: true }]);
  }
}

/** The demo is added starting tomorrow, so Today shows the countdown and "Start it today" tries the rest. */
export async function addDemoTrip() {
  const t = moveTrip(normalizeTrip(demo), addDays(localToday(), 1));
  if (await db.trips.get(t.id)) {
    t.id = t.id + '-' + Date.now().toString(36);
  }
  t.createdAt = t.updatedAt = Date.now();
  await db.trips.add(t);
  return t;
}

export async function renameTrip(trip: Trip) {
  const name = await promptText('Rename trip', 'Trip name', trip.name);
  if (!name || name === trip.name) return;
  await updateTrip(trip.id, (d) => { d.name = name.slice(0, 80); });
  toast('Renamed');
}

export async function duplicateTrip(trip: Trip) {
  const name = await promptText('Duplicate trip', 'Name for the copy', `${trip.name} (copy)`, 'Duplicate');
  if (!name) return;
  const c = await duplicate(trip.id, name);
  toast('Trip duplicated');
  return c;
}

export async function removeTrip(trip: Trip): Promise<boolean> {
  const shared = await beforeRemove(trip.id);
  const ok = await confirmDialog(
    'Delete this trip?',
    <>
      <p>
        “{trip.name}” and its ticket and receipt photos will be deleted from this device. This can’t be undone.
        {' '}Export it first if you might want it back.
      </p>
      {shared === 'stop' && <p><b>This trip is shared.</b> Deleting it also stops sharing: the people you shared it with keep their copy, but get no more changes.</p>}
      {shared === 'leave' && <p>You’ll also leave the shared trip. To get it back you’d ask with the invite link again.</p>}
    </>,
    'Delete trip',
    true,
  );
  if (!ok) return false;
  if (shared !== 'none') {
    try {
      const e = await engine();
      if (shared === 'stop') await e.stopSharing(trip.id);
      else if (shared === 'leave' && navigator.onLine) await e.leave(trip.id).catch(() => e.forget(trip.id));
      else await e.forget(trip.id);
    } catch (err) {
      if (shared === 'stop') {
        console.warn(err);
        toast('Couldn’t stop sharing: check your internet and try again.');
        return false;
      }
      await db.meta.bulkDelete(shareMetaKeys(trip.id));
    }
  }
  await deleteTrip(trip.id);
  toast('Trip deleted');
  return true;
}
