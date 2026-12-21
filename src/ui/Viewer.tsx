import { useEffect, useRef, useState } from 'preact/hooks';
import { getAttachment } from '../db/trips';
import { useAttachmentUrl } from './useBlobUrl';

export interface ViewItem {
  id: string;
  name: string;
}

interface Req {
  items: ViewItem[];
  index: number;
  caption: string;
}

let current: Req | null = null;
let notify: (() => void) | null = null;

/** Show ticket or receipt images full-screen on white, for scanning at a gate. */
export function openViewer(items: ViewItem[], index: number, caption: string) {
  current = { items, index, caption };
  notify?.();
}

/** Open a PDF (or any stored file) in the browser's own viewer. */
export async function openFile(id: string) {
  const a = await getAttachment(id);
  if (!a) return;
  const url = URL.createObjectURL(a.blob);
  const w = window.open(url, '_blank', 'noopener');
  if (!w) {
    const link = document.createElement('a');
    link.href = url;
    link.download = a.name;
    link.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

type WakeLock = { release: () => Promise<void> };

export function ViewerHost() {
  const [, force] = useState(0);
  const [i, setI] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const req = current;
  const item = req?.items[i];
  const url = useAttachmentUrl(item?.id);

  useEffect(() => {
    notify = () => force((n) => n + 1);
    return () => { notify = null; };
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (req && !d.open) {
      setI(req.index);
      d.showModal();
      closeBtn.current?.focus();
    }
    if (!req && d.open) d.close();
  }, [req]);

  // Keep the screen on while a ticket is showing, where the browser allows it.
  useEffect(() => {
    if (!req) return;
    let lock: WakeLock | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLock> } };
    nav.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
    return () => { lock?.release().catch(() => {}); };
  }, [req]);

  const close = () => {
    current = null;
    force((n) => n + 1);
  };
  const n = req?.items.length ?? 0;
  const step = (d: number) => setI((k) => (k + d + n) % n);

  return (
    <dialog
      ref={ref}
      class="viewer"
      aria-label={req ? `${req.caption}: ${item?.name ?? ''}` : 'Ticket'}
      onCancel={(e) => { e.preventDefault(); close(); }}
      onKeyDown={(e) => {
        if (n > 1 && e.key === 'ArrowRight') step(1);
        if (n > 1 && e.key === 'ArrowLeft') step(-1);
      }}
      onClick={(e) => { if (e.target === ref.current) close(); }}
    >
      {req && (
        <div class="vw">
          <div class="vw-img">{url ? <img src={url} alt={item?.name ?? 'Ticket'} /> : <p>Loading…</p>}</div>
          <p class="vw-cap">{req.caption}{n > 1 && ` · ${i + 1} of ${n}`}</p>
          <div class="btnrow" style="justify-content:center">
            {n > 1 && <button type="button" class="ghost" onClick={() => step(-1)} aria-label="Previous ticket">←</button>}
            <button type="button" class="primary" ref={closeBtn} onClick={close}>Close</button>
            {n > 1 && <button type="button" class="ghost" onClick={() => step(1)} aria-label="Next ticket">→</button>}
          </div>
          <p class="vw-tip">Turn your screen brightness up for scanners.</p>
        </div>
      )}
    </dialog>
  );
}
