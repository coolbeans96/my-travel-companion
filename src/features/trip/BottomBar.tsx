import { useEffect, useRef, useState } from 'preact/hooks';
import { TAB_ICON, tripHref } from '../../router';
import { BAR_SIZE, tabLabel as label, useTabOrder } from './tabOrder';

/** Phone navigation: four sections within thumb reach (chosen in Trip settings), the rest under More. */
export function BottomBar({ tripId, tab }: { tripId: string; tab: string }) {
  const [open, setOpen] = useState(false);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const order = useTabOrder();
  const MAIN = order.slice(0, BAR_SIZE);
  const others = order.slice(BAR_SIZE);
  const inMore = others.includes(tab);

  useEffect(() => {
    document.body.classList.add('has-bottombar');
    return () => document.body.classList.remove('has-bottombar');
  }, []);
  useEffect(() => setOpen(false), [tab]);
  useEffect(() => {
    if (!open) return;
    sheet.current?.querySelector<HTMLElement>('a')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        moreBtn.current?.focus();
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [open]);

  return (
    <>
      {open && (
        <>
          <div class="morescrim" onClick={() => setOpen(false)} />
          <div class="moresheet" id="moresheet" ref={sheet} role="menu" aria-label="More sections">
            {others.map((id) => (
              <a key={id} role="menuitem" href={tripHref(tripId, id)} aria-current={tab === id ? 'page' : undefined} onClick={() => setOpen(false)}>
                <span class="ic" aria-hidden="true">{TAB_ICON[id]}</span>
                {label(id)}
              </a>
            ))}
          </div>
        </>
      )}
      <nav class="bottombar" aria-label="Trip sections">
        {MAIN.map((id) => (
          <a key={id} href={tripHref(tripId, id)} aria-current={tab === id ? 'page' : undefined}>
            <span class="ic" aria-hidden="true">{TAB_ICON[id]}</span>
            {label(id)}
          </a>
        ))}
        <button
          type="button"
          ref={moreBtn}
          class={inMore ? 'on' : undefined}
          aria-expanded={open}
          aria-controls="moresheet"
          aria-label={inMore ? `More, now on ${label(tab)}` : 'More'}
          onClick={() => setOpen(!open)}
        >
          <span class="ic" aria-hidden="true">{inMore ? TAB_ICON[tab] : '☰'}</span>
          {inMore ? label(tab) : 'More'}
        </button>
      </nav>
    </>
  );
}
