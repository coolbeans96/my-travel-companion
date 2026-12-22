import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';

const KEY = 'tc.folded';
const read = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/**
 * A box that folds away under its heading. Folding is remembered on this
 * device per box name (not per day), so a folded box stays folded.
 * The list holds the boxes the user turned away from how they start.
 */
export function Fold({ name, title, extra, class: cls = '', startClosed = false, children }: {
  name: string;
  title: ComponentChildren;
  /** Shown at the right of the heading, e.g. a count. */
  extra?: ComponentChildren;
  class?: string;
  /** Folded until opened, for boxes needed now and then. */
  startClosed?: boolean;
  children: ComponentChildren;
}) {
  const [open, setOpen] = useState(() => read().includes(name) === startClosed);
  const toggle = (now: boolean) => {
    if (now === open) return;
    setOpen(now);
    const rest = read().filter((n) => n !== name);
    try {
      localStorage.setItem(KEY, JSON.stringify(now === !startClosed ? rest : [...rest, name]));
    } catch {
      // Not remembered: fine.
    }
  };
  return (
    <details class={`box fold ${cls}`} open={open} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        <h3>{title}</h3>
        {extra !== undefined && <span class="fold-extra">{extra}</span>}
      </summary>
      <div class="fold-body">{children}</div>
    </details>
  );
}
