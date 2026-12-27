import { useState } from 'preact/hooks';
import type { BookingStatus, ChecklistItem, ConfirmStatus, LinkItem, ToConfirmItem, Trip } from '../../model/schema';
import { fmtDate, localToday, newId } from '../../model/util';
import { parseSources } from '../../logic/textCopy';
import { toast } from '../../ui/dialogs';
import { updateTrip } from '../../db/trips';
import { nightsSummary, todayIndex } from '../../logic/itinerary';
import type { DayView } from '../../logic/dayswap';
import { tripHref } from '../../router';
import { OverviewMap } from './OverviewMap';
import { DayTitle, TripWeather } from '../today/Extras';
import { TicketLine } from './TicketTimes';
import { Fold } from '../../ui/Fold';
import { travelBookings } from '../../logic/bookings';

export function Overview({ trip, views }: { trip: Trip; views: DayView[] }) {
  const ti = todayIndex(trip);
  const nights = nightsSummary(trip);
  // Open whenever the overview is opened, as on a day.
  const [summary, setSummary] = useState(true);
  const places = new Set(trip.days.map((d) => d.base).filter(Boolean)).size;
  const length = `${trip.days.length} day${trip.days.length === 1 ? '' : 's'}`;
  const short = (date: string) => fmtDate(date, { day: 'numeric', month: 'short' });
  return (
    <>
      {/* The same card as a day's: label, title, details, weather. A tap on the title folds it. */}
      <div class="dayhero dh-card ov-card">
        <div class="dayhead">
          <DayTitle label="Overview" note={` · ${short(trip.startDate)} – ${short(trip.endDate)}`} title={places > 1 ? `${length}, ${places} places` : length} />
          {(nights || trip.endDate >= localToday()) && (
            <button type="button" class="dh-fold" aria-expanded={summary} onClick={() => setSummary(!summary)}>
              <span class="sr-only">Summary of the trip</span>
              <span aria-hidden="true">{summary ? '▾' : '▸'}</span>
            </button>
          )}
        </div>
        {summary && nights && <div class="meta">{nights}</div>}
        {summary && <TripWeather trip={trip} views={views} />}
      </div>
      <OverviewMap trip={trip} views={views} />
      <div class="ovgrid">
        <Fold name="ov-days" class="ovdays" title={`Days (${views.length})`}>
        <div class="scroll">
          <table class="ovtable stack">
            <thead>
              <tr><th>Day</th><th>Date</th><th>Base</th><th>Travel</th><th>Plan</th></tr>
            </thead>
            <tbody>
              {views.map((v) => {
                const d = v.content;
                return (
                  <tr key={v.slot} class={v.slot === ti ? 'today' : undefined}>
                    <td data-l="Day"><a href={tripHref(trip.id, 'itinerary', String(v.slot + 1))}>Day {v.slot + 1}</a></td>
                    <td data-l="Date">{fmtDate(v.date)}</td>
                    <td data-l="Base">{d.base}{d.stay && <><br /><small>{d.stay}</small></>}</td>
                    <td data-l="Travel">
                      {travelBookings(trip, trip.days[v.slot].id).map((b) => <TicketLine key={b.id} trip={trip} b={b} />)}
                      {d.international && <><span class="intl">International: {d.international}</span><br /></>}
                      {d.local && <>Local: {d.local}</>}
                    </td>
                    <td data-l="Plan">{d.plan || d.title || <span class="empty">Nothing planned yet</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </Fold>
        <Checklist trip={trip} fold="ov-todo" />
      </div>
      <ToConfirm trip={trip} views={views} />
    </>
  );
}

/** With `fold` (a name), the list folds away under its heading; each phone remembers. */
export function Checklist({ trip, fold }: { trip: Trip; fold?: string }) {
  const [text, setText] = useState('');
  // Bookings ticked off in this visit stay listed (struck through) until you leave,
  // with the status to go back to if unticked.
  const [ticked, setTicked] = useState<Map<string, BookingStatus>>(new Map());
  const [editing, setEditing] = useState<string | null>(null);

  const rows = [
    ...trip.bookings
      .filter((b) => b.status !== 'booked' || ticked.has(b.id))
      .map((b) => ({ key: 'b:' + b.id, text: ((b.status === 'booked' ? ticked.get(b.id) : b.status) === 'buy' ? 'Buy on the day: ' : 'Book: ') + b.title, note: b.details, done: b.status === 'booked', del: false })),
    ...trip.checklist.map((c) => ({ key: 'c:' + c.id, text: c.text, note: c.note, done: c.done, del: true })),
  ].sort((a, b) => Number(a.done) - Number(b.done));
  const left = rows.filter((r) => !r.done).length;

  const toggle = (key: string, done: boolean) => {
    const [kind, id] = [key.slice(0, 1), key.slice(2)];
    const was = trip.bookings.find((b) => b.id === id)?.status;
    if (kind === 'b' && done && was && was !== 'booked') setTicked((m) => new Map(m).set(id, was));
    updateTrip(trip.id, (t) => {
      if (kind === 'b') {
        const b = t.bookings.find((x) => x.id === id);
        if (b) b.status = done ? 'booked' : ticked.get(id) ?? 'todo';
      } else {
        const c = t.checklist.find((x) => x.id === id);
        if (c) c.done = done;
      }
    });
  };
  const add = (e: Event) => {
    e.preventDefault();
    const v = text.trim();
    if (!v) return;
    updateTrip(trip.id, (t) => {
      t.checklist.push({ id: newId('c'), text: v, note: '', done: false });
    });
    setText('');
  };

  const title = `To-do list (${left} left)`;
  const body = (
    <>
      {rows.length ? (
        <ul class="check">
          {rows.map((r) => {
            const item = r.del ? trip.checklist.find((c) => 'c:' + c.id === r.key) : undefined;
            if (item && editing === item.id) return <li key={r.key} class="ck-editing"><ChecklistEditor trip={trip} item={item} onDone={() => setEditing(null)} /></li>;
            return (
            <li key={r.key} class={r.done ? 'done' : ''}>
              <label class="tick">
                <input type="checkbox" checked={r.done} aria-label={`${r.text}: done`} onChange={(e) => toggle(r.key, e.currentTarget.checked)} />
              </label>
              {r.key.startsWith('b:') ? (
                <a class="t" href={tripHref(trip.id, 'bookings', r.key.slice(2))} aria-label={`${r.text}: open booking`}>
                  {r.text} <span class="go" aria-hidden="true">›</span>
                  {r.note && <small>{r.note}</small>}
                </a>
              ) : (
                <span class="t">{r.text}{r.note && <small>{r.note}</small>}</span>
              )}
              {item ? <button type="button" class="btn iconish" aria-label={`Edit “${r.text}”`} onClick={() => setEditing(item.id)}>✎</button> : <span />}
            </li>
            );
          })}
        </ul>
      ) : (
        <p class="empty">Nothing left to do. Bookings marked “to book” or “to buy” appear here too.</p>
      )}
      <form class="addrow" onSubmit={add}>
        <input type="text" value={text} placeholder="Add an item" aria-label="New checklist item" onInput={(e) => setText(e.currentTarget.value)} />
        <button class="primary" type="submit">Add</button>
      </form>
    </>
  );
  return fold ? (
    <Fold name={fold} class="hot" title={title}>{body}</Fold>
  ) : (
    <div class="box hot">
      <h3>{title}</h3>
      {body}
    </div>
  );
}

/** Change or remove one of your own items on the list (bookings are changed on the Bookings page). */
function ChecklistEditor({ trip, item, onDone }: { trip: Trip; item: ChecklistItem; onDone: () => void }) {
  const [text, setText] = useState(item.text);
  const [note, setNote] = useState(item.note);
  const [err, setErr] = useState('');
  const id = item.id;
  const save = async (e: Event) => {
    e.preventDefault();
    if (!text.trim()) return setErr('Say what to book or buy, or remove the item.');
    await updateTrip(trip.id, (t) => {
      const c = t.checklist.find((x) => x.id === item.id);
      if (!c) return;
      c.text = text.trim().slice(0, 200);
      c.note = note.trim().slice(0, 1000);
    });
    toast('Saved');
    onDone();
  };
  const remove = async () => {
    await updateTrip(trip.id, (t) => { t.checklist = t.checklist.filter((x) => x.id !== item.id); });
    toast('Removed');
    onDone();
  };
  return (
    <form class="editor tc-edit" onSubmit={save} noValidate>
      <div class="field">
        <label for={`ck-t-${id}`}>Item</label>
        <input id={`ck-t-${id}`} type="text" value={text} onInput={(e) => setText(e.currentTarget.value)} />
      </div>
      <div class="field">
        <label for={`ck-n-${id}`}>Note</label>
        <textarea id={`ck-n-${id}`} rows={2} value={note} placeholder="Optional, e.g. where to buy it" onInput={(e) => setNote(e.currentTarget.value)} />
      </div>
      <p class="err" role="alert">{err}</p>
      <div class="btnrow">
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        <button class="danger" type="button" style="margin-left:auto" onClick={remove}>Remove</button>
      </div>
    </form>
  );
}

const STATUS = { ok: 'Confirmed', part: 'Partly confirmed', no: 'Not confirmed' } as const;

function ToConfirm({ trip, views }: { trip: Trip; views: DayView[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const left = trip.toConfirm.filter((t) => t.status !== 'ok' && !t.done).length;
  // Show the day number where the item's day currently sits (after swaps).
  const slotOf = (dayId: string) => views.findIndex((v) => v.content.id === dayId);
  const toggle = (id: string, done: boolean) =>
    updateTrip(trip.id, (t) => {
      const q = t.toConfirm.find((x) => x.id === id);
      if (q) q.done = done;
    });
  return (
    <Fold name="ov-confirm" class="ovconfirm" title={<>To confirm{trip.toConfirm.length ? ` (${left} still open)` : ''}</>}>
      <p class="empty" style="margin-bottom:10px">
        {trip.toConfirm.length ? 'Tick an item once you’ve confirmed it yourself.' : 'Opening hours, timetables or prices to check before you go.'}
      </p>
      <ul class="tc">
        {trip.toConfirm.map((q) => {
          if (editing === q.id) return <li key={q.id} class="tc-editing"><ConfirmEditor trip={trip} views={views} item={q} onDone={() => setEditing(null)} /></li>;
          const s = q.dayId ? slotOf(q.dayId) : -1;
          return (
            <li key={q.id} class={q.done ? 'done' : ''}>
              <label class="hit"><input type="checkbox" checked={q.done} aria-label={`Mark “${q.title}” as confirmed`} onChange={(e) => toggle(q.id, e.currentTarget.checked)} /></label>
              <div>
                <b>{q.title}</b> <span class={`st ${q.status}`}>{STATUS[q.status]}</span>{' '}
                {s >= 0 && <a class="tag" href={tripHref(trip.id, 'itinerary', String(s + 1))}>Day {s + 1}</a>}
                {q.notes && <p>{q.notes}</p>}
                {q.sources.length > 0 && (
                  <small>
                    Sources:{' '}
                    {q.sources.map((src, i) => (
                      <span key={i}>{i > 0 && ' · '}<a href={src.url} target="_blank" rel="noopener">{src.label}</a></span>
                    ))}
                  </small>
                )}
              </div>
              <button type="button" class="btn iconish" aria-label={`Edit “${q.title}”`} onClick={() => setEditing(q.id)}>✎</button>
            </li>
          );
        })}
      </ul>
      {editing === 'new' ? (
        <ConfirmEditor trip={trip} views={views} item={null} onDone={() => setEditing(null)} />
      ) : (
        <button type="button" class="ghost" onClick={() => setEditing('new')}>+ Add something to confirm</button>
      )}
    </Fold>
  );
}

const sourcesText = (s: LinkItem[]) => s.map((x) => `${x.label} ${x.url}`).join('\n');

function ConfirmEditor({ trip, views, item, onDone }: { trip: Trip; views: DayView[]; item: ToConfirmItem | null; onDone: () => void }) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [status, setStatus] = useState<ConfirmStatus>(item?.status ?? 'no');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [dayId, setDayId] = useState(item?.dayId ?? '');
  const [links, setLinks] = useState(sourcesText(item?.sources ?? []));
  const [err, setErr] = useState('');
  const id = item?.id ?? 'new';
  const save = async (e: Event) => {
    e.preventDefault();
    if (!title.trim()) return setErr('Say what needs confirming.');
    await updateTrip(trip.id, (t) => {
      let q = t.toConfirm.find((x) => x.id === item?.id);
      if (!q) {
        q = { id: newId('q'), title: '', status: 'no', notes: '', sources: [], dayId: '', done: false };
        t.toConfirm.push(q);
      }
      q.title = title.trim().slice(0, 160);
      q.status = status;
      q.notes = notes.trim().slice(0, 1000);
      q.dayId = dayId;
      q.sources = parseSources(links);
    });
    toast(item ? 'Saved' : 'Added');
    onDone();
  };
  const remove = async () => {
    if (!item) return;
    await updateTrip(trip.id, (t) => { t.toConfirm = t.toConfirm.filter((x) => x.id !== item.id); });
    toast('Removed');
    onDone();
  };
  return (
    <form class="editor tc-edit" onSubmit={save} noValidate>
      <div class="field">
        <label for={`tc-t-${id}`}>What to confirm</label>
        <input id={`tc-t-${id}`} type="text" value={title} placeholder="e.g. Museum opening hours" onInput={(e) => setTitle(e.currentTarget.value)} />
      </div>
      <div class="row2">
        <div class="field">
          <label for={`tc-s-${id}`}>How sure</label>
          <select id={`tc-s-${id}`} value={status} onChange={(e) => setStatus(e.currentTarget.value as ConfirmStatus)}>
            {(Object.keys(STATUS) as ConfirmStatus[]).map((k) => <option key={k} value={k}>{STATUS[k]}</option>)}
          </select>
        </div>
        <div class="field">
          <label for={`tc-d-${id}`}>Day</label>
          <select id={`tc-d-${id}`} value={dayId} onChange={(e) => setDayId(e.currentTarget.value)}>
            <option value="">Whole trip</option>
            {views.map((v) => <option key={v.content.id} value={v.content.id}>Day {v.slot + 1}{v.content.title ? `: ${v.content.title}` : ''}</option>)}
          </select>
        </div>
      </div>
      <div class="field">
        <label for={`tc-n-${id}`}>Notes</label>
        <textarea id={`tc-n-${id}`} rows={2} value={notes} onInput={(e) => setNotes(e.currentTarget.value)} />
      </div>
      <div class="field">
        <label for={`tc-l-${id}`}>Where to check (one link per line, optional name first)</label>
        <textarea id={`tc-l-${id}`} rows={2} value={links} placeholder="Official site https://…" onInput={(e) => setLinks(e.currentTarget.value)} />
      </div>
      <p class="err" role="alert">{err}</p>
      <div class="btnrow">
        <button class="primary" type="submit">{item ? 'Save' : 'Add'}</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        {item && <button class="danger" type="button" style="margin-left:auto" onClick={remove}>Remove</button>}
      </div>
    </form>
  );
}
