import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { tripHref } from '../../router';
import { tabLabel, useTabOrder } from './tabOrder';
import { TabIcon } from './TabIcon';

/** Width of an arrow at the edge, as in today.css. */
const ARROW = 40;

/** Phone navigation: every section in one row that slides sideways, in the order chosen in Trip settings. */
export function BottomBar({ tripId, tab }: { tripId: string; tab: string }) {
  const bar = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  const order = useTabOrder();
  /** Whether there is more to see on each side. */
  const [more, setMore] = useState({ left: false, right: false });
  const look = () => {
    const row = bar.current;
    if (!row) return;
    const left = row.scrollLeft > 4;
    const right = row.scrollLeft < row.scrollWidth - row.clientWidth - 4;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  };
  const slide = (left: number, calm = false) =>
    bar.current?.scrollTo({ left, behavior: calm || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  // Nearly a full width on, so the last tab you saw is still there.
  const page = (dir: -1 | 1) => bar.current && slide(bar.current.scrollLeft + dir * (bar.current.clientWidth - 2 * ARROW));

  useEffect(() => {
    document.body.classList.add('has-bottombar');
    addEventListener('resize', look);
    return () => {
      document.body.classList.remove('has-bottombar');
      removeEventListener('resize', look);
    };
  }, []);

  // Keep the tab you're on in view and clear of the arrows. It stays put when that's already so.
  useLayoutEffect(() => {
    const row = bar.current;
    const on = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !on) return;
    const most = on.offsetLeft - ARROW;
    const least = on.offsetLeft + on.offsetWidth + ARROW - row.clientWidth;
    slide(Math.min(most, Math.max(least, row.scrollLeft)), !shown.current);
    shown.current = true;
    look();
  }, [tab, order.join()]);

  // The arrows are for thumbs: a keyboard or screen reader reaches every tab without them.
  const arrow = (side: 'left' | 'right') =>
    more[side] && (
      <button type="button" class={'bb-go ' + side} tabIndex={-1} aria-hidden="true" onClick={() => page(side === 'left' ? -1 : 1)}>
        <svg viewBox="0 0 24 24"><path d={side === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>
      </button>
    );

  return (
    <nav class="bottombar" aria-label="Trip sections">
      <div class="bb-row" ref={bar} onScroll={look}>
        {order.map((id) => (
          <a key={id} class={tab === id ? 'on' : undefined} href={tripHref(tripId, id)} aria-current={tab === id ? 'page' : undefined}>
            <TabIcon tab={id} />
            {tabLabel(id)}
          </a>
        ))}
      </div>
      {arrow('left')}
      {arrow('right')}
    </nav>
  );
}
