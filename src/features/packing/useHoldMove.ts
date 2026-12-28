import { useEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';

/** How long to hold before a name can be moved, and how far a finger may wander meanwhile. */
const HOLD_MS = 350;
const SLOP = 8;

interface Block { key: string; rows: HTMLTableRowElement[]; cells: HTMLElement[]; top: number; h: number }
interface Drag { cat: boolean; at: number; list: Block[]; me: Block; id: number; y0: number; y: number; s0: number; to: number; moved: boolean }

interface Options {
  /** Says why not, if things can't be moved now. */
  canMove: () => boolean;
  /** `keys` are the names of categories or the ids of items, in their new order. */
  onMove: (cat: boolean, keys: string[], key: string) => void;
}

/**
 * Hold a name in the table, then slide it up or down: an item within its
 * category, or a whole category. Only the picture moves until the finger lifts;
 * then the new order is saved. Rows carry data-c (category) and data-i (item);
 * the things to hold have data-item or data-cat.
 *
 * While `busy`, the table must not be drawn again: the rows are being held.
 */
export function useHoldMove(ref: RefObject<HTMLDivElement | null>, options: Options) {
  const busy = useRef(false);
  const opts = useRef(options);
  opts.current = options;
  const [, redraw] = useState(0);

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    let drag: Drag | null = null;
    let hold: ReturnType<typeof setTimeout> | undefined;
    let start = { x: 0, y: 0, id: 0 };
    let noClick = false;
    const grip = (e: Event) => {
      const b = (e.target as Element | null)?.closest?.<HTMLElement>('[data-item], [data-cat]');
      return b && box.contains(b) ? b : null;
    };
    const inner = () => box.scrollHeight > box.clientHeight + 1 && box.classList.contains('wide');
    const pos = () => scrollY + (inner() ? box.scrollTop : 0);
    const stopHold = () => { clearTimeout(hold); hold = undefined; };

    const blocks = (b: HTMLElement) => {
      const tr = b.closest('tr')!;
      // What's packed for someone else isn't a category: it stays last.
      const trs = [...box.querySelectorAll<HTMLTableRowElement>('tbody tr:not([data-tone="for"])')];
      const c = tr.dataset.c!;
      const cat = b.dataset.cat !== undefined;
      const groups: [string, HTMLTableRowElement[]][] = cat
        ? [...new Set(trs.map((r) => r.dataset.c!))].map((k) => [k, trs.filter((r) => r.dataset.c === k)])
        : trs.filter((r) => r.dataset.c === c).map((r) => [r.dataset.i!, [r]]);
      const list = groups.map(([key, rows]): Block => {
        const top = rows[0].getBoundingClientRect().top;
        // The category's own cell belongs to the whole group, so it stays put when one item moves.
        const cells = rows.flatMap((r) => [...r.cells].filter((x) => cat || !x.classList.contains('cat')));
        return { key, rows, cells, top, h: rows.at(-1)!.getBoundingClientRect().bottom - top };
      });
      return { cat, list, at: groups.findIndex(([k]) => k === (cat ? c : tr.dataset.i)) };
    };

    const slide = () => {
      if (!drag) return;
      const { list, at, me } = drag;
      const end = list.at(-1)!;
      const dy = Math.min(end.top + end.h - me.top - me.h, Math.max(list[0].top - me.top, drag.y - drag.y0 + pos() - drag.s0));
      if (Math.abs(drag.y - drag.y0) > 5) drag.moved = true;
      let to = at;
      list.forEach((b, i) => {
        let shift = dy;
        if (i < at) {
          shift = me.top + dy < b.top + b.h / 2 ? me.h : 0;
          if (shift) to--;
        } else if (i > at) {
          shift = me.top + me.h + dy > b.top + b.h / 2 ? -me.h : 0;
          if (shift) to++;
        }
        for (const c of b.cells) c.style.transform = shift ? `translateY(${shift}px)` : '';
      });
      drag.to = to;
    };

    /** Near the top or bottom of the screen the list keeps scrolling. */
    const edge = () => {
      if (!drag) return;
      if (drag.moved) {
        const top = box.querySelector('thead')!.getBoundingClientRect().bottom;
        const bar = document.querySelector<HTMLElement>('.bottombar')?.offsetHeight ?? 0;
        const bottom = Math.min(innerHeight - bar, inner() ? box.getBoundingClientRect().bottom : Infinity);
        const v = drag.y < top + 36 ? -7 : drag.y > bottom - 44 ? 7 : 0;
        const first = drag.list[0].rows[0].getBoundingClientRect().top;
        const last = drag.list.at(-1)!.rows.at(-1)!.getBoundingClientRect().bottom;
        if (v && (v < 0 ? first < top : last > bottom)) {
          if (inner() && (v < 0 ? box.scrollTop > 0 : box.scrollTop < box.scrollHeight - box.clientHeight - 1)) box.scrollTop += v;
          else scrollBy(0, v);
          slide();
        }
      }
      requestAnimationFrame(edge);
    };

    const begin = (b: HTMLElement) => {
      hold = undefined;
      if (!b.isConnected) return;
      noClick = true;
      if (!opts.current.canMove()) return;
      const g = blocks(b);
      const me = g.list[g.at];
      if (!me) return;
      drag = { ...g, me, id: start.id, y0: start.y, y: start.y, s0: pos(), to: g.at, moved: false };
      busy.current = true;
      box.classList.add('moving');
      for (const c of me.cells) c.classList.add('lift');
      me.rows[0].classList.add('lift-a');
      me.rows.at(-1)!.classList.add('lift-z');
      try { navigator.vibrate?.(15); } catch { /* not on this phone */ }
      requestAnimationFrame(edge);
    };

    const drop = (keep: boolean) => {
      stopHold();
      // The tap that ends a hold comes right after this; anything later is a new tap.
      if (noClick) setTimeout(() => { noClick = false; }, 120);
      if (!drag) return;
      const g = drag;
      drag = null;
      for (const b of g.list) {
        for (const c of b.cells) { c.style.transform = ''; c.classList.remove('lift'); }
        for (const r of b.rows) r.classList.remove('lift-a', 'lift-z');
      }
      box.classList.remove('moving');
      busy.current = false;
      if (keep && g.to !== g.at) {
        const keys = g.list.map((b) => b.key);
        keys.splice(g.to, 0, keys.splice(g.at, 1)[0]);
        opts.current.onMove(g.cat, keys, g.me.key);
      }
      redraw((n) => n + 1);
    };

    const down = (e: PointerEvent) => {
      if (drag) return;
      stopHold();
      if (e.button || !e.isPrimary) return;
      noClick = false;
      const b = grip(e);
      if (!b) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      hold = setTimeout(() => begin(b), HOLD_MS);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== start.id) return;
      if (drag) {
        drag.y = e.clientY;
        slide();
      } else if (hold && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) stopHold();
    };
    const up = (e: PointerEvent) => { if (e.pointerId === start.id) drop(true); };
    const cancel = (e: PointerEvent) => { if (e.pointerId === start.id) drop(false); };
    const away = () => drop(false);
    const touch = (e: TouchEvent) => { if (drag && e.cancelable) e.preventDefault(); };
    const menu = (e: Event) => { if (grip(e)) e.preventDefault(); };
    const click = (e: Event) => {
      if (!noClick) return;
      noClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    /** Without a finger: Alt with the up or down arrow. */
    const key = (e: KeyboardEvent) => {
      const b = grip(e);
      const v = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (!b || !e.altKey || !v || drag) return;
      e.preventDefault();
      if (!opts.current.canMove()) return;
      const g = blocks(b);
      const keys = g.list.map((x) => x.key);
      const mine = keys[g.at];
      if (g.at + v < 0 || g.at + v >= keys.length) return;
      keys.splice(g.at + v, 0, keys.splice(g.at, 1)[0]);
      opts.current.onMove(g.cat, keys, mine);
    };

    addEventListener('pointerdown', down);
    box.addEventListener('contextmenu', menu);
    box.addEventListener('keydown', key);
    box.addEventListener('touchmove', touch, { passive: false });
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    addEventListener('blur', away);
    addEventListener('click', click, true);
    return () => {
      stopHold();
      drag = null;
      busy.current = false;
      removeEventListener('pointerdown', down);
      box.removeEventListener('contextmenu', menu);
      box.removeEventListener('keydown', key);
      box.removeEventListener('touchmove', touch);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      removeEventListener('blur', away);
      removeEventListener('click', click, true);
    };
  }, [ref]);

  return busy;
}
