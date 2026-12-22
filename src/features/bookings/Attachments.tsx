import { useLive } from '../../db/live';
import { db } from '../../db/db';
import type { Attachment } from '../../model/schema';
import { openViewer } from '../../ui/Viewer';
import { useAttachmentUrl } from '../../ui/useBlobUrl';
import { useLiveShare } from '../../sync/state';

export type AttachmentMeta = Pick<Attachment, 'id' | 'name' | 'type' | 'size'>;

/** Metadata (no blobs) for a list of attachment ids, in that order. */
export function useAttachmentMeta(ids: string[]): AttachmentMeta[] | undefined {
  return useLive(async () => {
    const rows = await db.attachments.bulkGet(ids);
    return rows.filter((a): a is Attachment => !!a).map(({ id, name, type, size }) => ({ id, name, type, size }));
  }, [ids.join(',')]);
}

export const isImage = (a: { type: string }) => a.type.startsWith('image/');

function Thumb({ a, onOpen }: { a: AttachmentMeta; onOpen: () => void }) {
  const url = useAttachmentUrl(isImage(a) ? a.id : null);
  return (
    <button type="button" class="thumb" onClick={onOpen} aria-label={`Show ${a.name} full-screen`}>
      {url ? <img src={url} alt="" /> : <span aria-hidden="true">…</span>}
    </button>
  );
}

/** Ticket or receipt thumbnails. Photos and PDFs open full-screen in the app, one after another. */
export function AttachmentStrip({ ids, caption, tripId }: { ids: string[]; caption: string; tripId?: string }) {
  const metas = useAttachmentMeta(ids);
  const live = useLiveShare(tripId ?? '');
  if (!metas) return null;
  const have = new Set(metas.map((a) => a.id));
  const missing = ids.filter((id) => !have.has(id));
  // Files shared by someone else that haven't reached this phone yet.
  const coming = missing.filter((id) => live.files[id]).length;
  const inSharedTrip = !!tripId && !!live.myUid;
  if (!metas.length && !coming) return null;
  const items = metas.map((a) => ({ id: a.id, name: a.name, pdf: !isImage(a) }));
  const open = (a: AttachmentMeta) => openViewer(items, metas.indexOf(a), caption);
  const others = missing.length - coming;
  return (
    <div class="tix">
      {metas.map((a) =>
        isImage(a) ? (
          <Thumb key={a.id} a={a} onOpen={() => open(a)} />
        ) : (
          <button key={a.id} type="button" class="file" onClick={() => open(a)} aria-label={`Show ${a.name} full-screen`}>
            📄 {a.name}
          </button>
        ),
      )}
      {coming > 0 && (
        <span class="note" aria-live="polite">
          {coming} shared file{coming === 1 ? '' : 's'} {navigator.onLine ? 'downloading…' : 'will download when you’re online.'}
        </span>
      )}
      {others > 0 && (
        <span class="note">
          {inSharedTrip
            ? `${others} file(s) not shared: they stay on the phone that added them.`
            : `${others} file(s) missing: import the zip export to restore them.`}
        </span>
      )}
    </div>
  );
}

export function fmtSize(bytes: number): string {
  return bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}
