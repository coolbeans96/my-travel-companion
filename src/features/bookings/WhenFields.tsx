import { useState } from 'preact/hooks';
import type { Id, Trip } from '../../model/schema';
import { fmtDate } from '../../model/util';
import { kindIcon } from '../../logic/bookings';
import { setFirstDate, type Shape, type When } from '../../logic/bookingWhen';
import { TimeField } from '../itinerary/QuickStop';

/** `dates`: a date was changed, so the ticked days follow it. */
type Change = (next: When, dates?: boolean) => void;

const ENDS: Record<Exclude<Shape, 'event'>, [string, string]> = {
  journey: ['Departs', 'Arrives'],
  hire: ['Pick-up', 'Return'],
  stay: ['Check-in', 'Check-out'],
};

/** The dates, times and places of a booking, in the form that fits its type. */
export function WhenFields({ id, shape, w, onChange }: { id: string; shape: Shape; w: When; onChange: Change }) {
  const [more, setMore] = useState(false);
  const first = (d1: string) => onChange(setFirstDate(shape, w, d1), true);

  if (shape === 'event') {
    const last = !!w.d2 && w.d2 !== w.d1;
    return (
      <>
        <End id={id + '-1'} title="Date and time" name="" d={w.d1} t={w.t1} onDate={first} onTime={(t1) => onChange({ ...w, t1 })} />
        {last || more ? (
          <div class="field">
            <label for={id + '-last'}>Last day</label>
            <div class="when-row">
              <input id={id + '-last'} type="date" min={w.d1 || undefined} value={last ? w.d2 : ''} onInput={(e) => onChange({ ...w, d2: e.currentTarget.value }, true)} />
              <button type="button" class="link" onClick={() => { setMore(false); onChange({ ...w, d2: '' }, true); }}>Remove</button>
            </div>
          </div>
        ) : (
          <p class="when-more"><button type="button" class="link" onClick={() => setMore(true)}>Add an end date</button></p>
        )}
        <div class="field">
          <label for={id + '-p1'}>Place (optional)</label>
          <input id={id + '-p1'} type="text" placeholder="e.g. Alfama" value={w.p1} onInput={(e) => onChange({ ...w, p1: e.currentTarget.value })} />
        </div>
      </>
    );
  }

  const [a, z] = ENDS[shape];
  const place = shape !== 'stay';
  return (
    <>
      <End id={id + '-1'} title={a} name={a} d={w.d1} t={w.t1} onDate={first} onTime={(t1) => onChange({ ...w, t1 })}
        place={place ? { value: w.p1, label: `${a} from`, hint: 'From, e.g. Lisbon T1', set: (p1) => onChange({ ...w, p1 }) } : undefined} />
      <End id={id + '-2'} title={z} name={z} d={w.d2} t={w.t2} onDate={(d2) => onChange({ ...w, d2 }, true)} onTime={(t2) => onChange({ ...w, t2 })}
        place={place ? { value: w.p2, label: `${z} at`, hint: shape === 'hire' ? 'To, if it’s somewhere else' : 'To, e.g. Porto', set: (p2) => onChange({ ...w, p2 }) } : undefined} />
    </>
  );
}

function End({ id, title, name, d, t, onDate, onTime, place }: {
  id: string; title: string; name: string; d: string; t: string; onDate: (v: string) => void; onTime: (v: string) => void;
  place?: { value: string; label: string; hint: string; set: (v: string) => void };
}) {
  return (
    <div class="field" role="group" aria-labelledby={id + '-h'}>
      <span class="lbl" id={id + '-h'}>{title}</span>
      <div class="when-row">
        <label class="sr-only" for={id + '-d'}>{name ? `${name}: date` : 'Date'}</label>
        <input id={id + '-d'} type="date" value={d} onInput={(e) => onDate(e.currentTarget.value)} />
        <label class="sr-only" for={id + '-t'}>{name ? `${name}: time` : 'Time'}</label>
        <TimeField id={id + '-t'} value={t} onChange={onTime} />
      </div>
      {place && <input class="when-place" type="text" aria-label={place.label} placeholder={place.hint} value={place.value} onInput={(e) => place.set(e.currentTarget.value)} />}
    </div>
  );
}

/**
 * The top line of the ticket: shown as the app writes it, or typed by hand. `own` is null
 * while the app writes it; `before` is the owner's wording when the form opened.
 */
export function LineField({ id, kind, title, line, before, own, onOwn }: { id: string; kind: string; title: string; line: string; before: string | null; own: string | null; onOwn: (v: string | null) => void }) {
  if (own !== null)
    return (
      <div class="field">
        <label for={id}>Date line</label>
        <input id={id} type="text" value={own} onInput={(e) => onOwn(e.currentTarget.value)} />
        <p class="hint">Written by you. <button type="button" class="link" onClick={() => onOwn(null)}>Let the app write it</button><br />Only this line is saved, not the dates and times above.</p>
      </div>
    );
  return (
    <div class="field">
      <span class="lbl">Date line</span>
      <div class="bk-top line-shown">
        <span aria-hidden="true">{kindIcon(kind || title)}</span>
        <span>{[kind.trim(), line].filter(Boolean).join(' · ') || 'Whole trip'}</span>
      </div>
      {before ? (
        <p class="hint">Written by the app. Your wording was “{before}”. <button type="button" class="link" onClick={() => onOwn(before)}>Put it back</button></p>
      ) : (
        <p class="hint">Written by the app. <button type="button" class="link" onClick={() => onOwn(line)}>Write my own</button></p>
      )}
    </div>
  );
}

/** The days a booking shows on: worked out from its dates, or ticked by hand. `own` is null while they follow the dates. */
export function DaysField({ id, trip, dated, auto, own, onOwn }: { id: string; trip: Trip; dated: boolean; auto: Id[]; own: Id[] | null; onOwn: (v: Id[] | null) => void }) {
  if (own === null) {
    const n = trip.days.map((d, i) => (auto.includes(d.id) ? i + 1 : 0)).filter(Boolean);
    const run = n.length > 2 && n[n.length - 1] - n[0] === n.length - 1;
    const text = run ? `Day ${n[0]} to Day ${n[n.length - 1]}` : n.map((x) => `Day ${x}`).join(' and ');
    return (
      <div class="field">
        <p class="when-days">
          {text ? <>Shows on <b>{text}</b>.</> : dated ? 'These dates are outside the trip, so it won’t show on a day.' : 'No date: it counts for the whole trip.'}{' '}
          <button type="button" class="link" aria-label="Change the days it shows on" onClick={() => onOwn(auto)}>Change</button>
        </p>
      </div>
    );
  }
  return (
    <div class="field">
      <span class="lbl" id={id}>Shows on these days</span>
      <div class="chips" role="group" aria-labelledby={id}>
        {trip.days.map((d, i) => (
          <label class="chip" key={d.id}>
            <input type="checkbox" checked={own.includes(d.id)} onChange={(e) => onOwn(e.currentTarget.checked ? [...own, d.id] : own.filter((x) => x !== d.id))} />
            Day {i + 1} <small>{fmtDate(d.date, { day: 'numeric', month: 'short' })}</small>
          </label>
        ))}
      </div>
      <p class="hint">Leave all unticked for whole-trip items like insurance.{dated && <> <button type="button" class="link" onClick={() => onOwn(null)}>Follow the dates instead</button></>}</p>
    </div>
  );
}
