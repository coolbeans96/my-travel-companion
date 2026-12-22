/**
 * "Share with the group" for one ticket file of a booking, in a shared trip.
 * Off by default. The file is locked (encrypted) on this phone before it is sent.
 */
import { useLive } from '../../db/live';
import { FILE_LIMIT } from '../../sync/files';
import { engine, getShare, useLiveShare } from '../../sync/state';
import { toast } from '../../ui/dialogs';
import type { AttachmentMeta } from './Attachments';

/** The trip's sharing details, or null when it isn't shared (or sharing ended). */
export function useActiveShare(tripId: string) {
  const share = useLive(async () => (await getShare(tripId)) ?? null, [tripId]);
  return share && !share.ended ? share : null;
}

export function ShareFile({ tripId, a }: { tripId: string; a: AttachmentMeta }) {
  const share = useActiveShare(tripId);
  const live = useLiveShare(tripId);
  if (!share) return null;

  const online = live.files[a.id];
  const out = live.filesOut[a.id];
  const on = out === 'up' || (!!online && out !== 'del');
  const sharer = online && online.by !== live.myUid ? live.members.find((m) => m.uid === online.by)?.name || 'someone' : '';
  const tooBig = !a.type.startsWith('image/') && a.size > FILE_LIMIT;

  let note = live.fileNotes[a.id] ?? '';
  if (!note) {
    if (out === 'up') note = navigator.onLine ? 'Sending…' : 'Will send when you’re online.';
    else if (out === 'del') note = navigator.onLine ? 'Removing…' : 'Will be removed when you’re online.';
    else if (online) note = sharer ? `Shared by ${sharer}` : 'Shared';
    else if (tooBig) note = 'Too big to share (over 5 MB).';
  }

  const toggle = async (yes: boolean) => {
    try {
      const e = await engine();
      if (yes) await e.shareFile(tripId, a.id);
      else {
        await e.unshareFile(tripId, a.id);
        toast('No longer shared. Anyone who already has it keeps their copy.');
      }
    } catch (er) {
      console.warn(er);
      toast('Couldn’t change sharing for this file. Try again.');
    }
  };

  return (
    <div class="share-file">
      {share.role === 'viewer' ? null : (
        <label class="chip">
          <input type="checkbox" checked={on} disabled={tooBig && !on} onChange={(e) => toggle(e.currentTarget.checked)} />
          Share with the group
        </label>
      )}
      {note && <small aria-live="polite">{note}</small>}
    </div>
  );
}
