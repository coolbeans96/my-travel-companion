import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

type WakeLock = { release: () => Promise<void> };

/**
 * Full-screen card in large type, to hold up to a taxi driver, waiter or
 * helper. Keeps the screen on while open, where the browser allows it.
 */
export function ShowCard({ label, onClose, children, actions }: {
  label: string;
  onClose: () => void;
  children: ComponentChildren;
  actions?: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    closeBtn.current?.focus();
    let lock: WakeLock | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLock> } };
    nav.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
    return () => {
      lock?.release().catch(() => {});
      if (d?.open) d.close();
    };
  }, []);

  return (
    <dialog ref={ref} class="showcard" aria-label={label} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div class="sc-body">{children}</div>
      <div class="btnrow sc-actions">
        {actions}
        <button type="button" class="primary" ref={closeBtn} onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}
