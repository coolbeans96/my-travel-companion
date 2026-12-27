import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Trip } from '../../model/schema';
import { fmtDate } from '../../model/util';
import { dayViews } from '../../logic/dayswap';
import { todayIndex } from '../../logic/itinerary';
import { go, tripHref } from '../../router';
import { useFormPage } from '../../ui/useFormPage';
import { PageHead } from '../../ui/PageHead';
import { Overview } from './Overview';
import { DayPage } from './DayPage';
import { DayEditor } from './DayEditor';

/** sub: '' = today (or overview), 'overview', a 1-based day number, or 'edit-2' for the form of day 2. */
export function Itinerary({ trip, sub }: { trip: Trip; sub: string }) {
  const views = dayViews(trip);
  const ti = todayIndex(trip);
  const asksEdit = /^edit-\d+$/.test(sub);
  const n = Number(sub.replace(/^edit-/, ''));
  const sel = sub === 'overview' ? 0 : Number.isInteger(n) && n >= 1 && n <= views.length ? n : ti >= 0 && sub === '' ? ti + 1 : 0;
  const strip = useRef<HTMLDivElement>(null);

  const editing = asksEdit && sel > 0;
  const page = useFormPage({ open: editing ? sub : '', home: tripHref(trip.id, 'itinerary', String(sel)), what: 'this day' });
  // Centre the chosen day in the row of days. A layout effect, so it runs before App marks a new page as seen.
  useLayoutEffect(() => {
    // The whole header line slides, so "Plan" makes room for the days.
    const row = strip.current?.closest<HTMLElement>('.hd-row');
    const btn = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !btn) return;
    // Back: move only the row, so the page stays where you were on it.
    if (history.state?.seen) row.scrollLeft = btn.offsetLeft - (row.clientWidth - btn.offsetWidth) / 2;
    else btn.scrollIntoView({ block: 'nearest', inline: 'center' });
    // Keep "Plan" in view when the choice fits beside it.
    if (sel === 0 || btn.offsetLeft + btn.offsetWidth <= row.clientWidth - 28) row.scrollLeft = 0;
  }, [sel]);

  const pick = (k: number) => go(tripHref(trip.id, 'itinerary', k === 0 ? 'overview' : String(k)));
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const k = Math.min(views.length, Math.max(0, sel + (e.key === 'ArrowRight' ? 1 : -1)));
    pick(k);
    setTimeout(() => strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus(), 0);
  };

  const view = sel ? views[sel - 1] : null;
  return (
    <section aria-label="Itinerary">
      {!editing && (
        <PageHead tab="itinerary" title="Plan" class="plan-head" action={
          <div class="days" ref={strip} role="toolbar" aria-label="Choose overview or a day" onKeyDown={onKey}>
            <button type="button" class="ov" aria-label="Trip overview" aria-pressed={sel === 0} onClick={() => pick(0)}>
              Overview<small>{fmtDate(trip.startDate, { day: 'numeric', month: 'short' })} – {fmtDate(trip.endDate, { day: 'numeric', month: 'short' })}</small>
            </button>
            {views.map((v) => (
              <button
                key={v.slot}
                type="button"
                aria-pressed={sel === v.slot + 1}
                class={v.slot === ti ? 'today' : undefined}
                aria-label={`Day ${v.slot + 1}, ${fmtDate(v.date, { weekday: 'long', day: 'numeric', month: 'long' })}${v.slot === ti ? ', today' : ''}`}
                onClick={() => pick(v.slot + 1)}
              >
                Day {v.slot + 1}<small>{v.slot === ti ? 'Today' : fmtDate(v.date)}</small>
              </button>
            ))}
          </div>
        } />
      )}
      {!view ? (
        <Overview trip={trip} views={views} />
      ) : editing ? (
        <DayEditor trip={trip} day={view.content} slot={view.slot} date={view.date} onDone={page.close} onDirty={page.onDirty} />
      ) : (
        <DayPage trip={trip} view={view} onEdit={() => page.enter(tripHref(trip.id, 'itinerary', 'edit-' + sel))} />
      )}
      {!editing && <p class="note">Times and travel durations are estimates. Check flight and train times against your tickets.</p>}
    </section>
  );
}
