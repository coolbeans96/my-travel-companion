import { Fragment, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { StopForm, TimeButton, saveDay, saveLeg } from './QuickStop';
import { DayTitle, WeatherBox, WeatherGlance } from '../today/Extras';
import { fmtClock, fmtDur, legLeaveBy } from '../../logic/today';
import { TripMap } from '../../ui/map/TripMap';
import { directionsTo, type MapPoint } from '../../ui/map/types';
import { KIND_COLOR, placePoint } from '../places/Places';
import type { PlaceKind } from '../../logic/placeKinds';
import { locateDay, needsLookup, offerStopPins, pinStop } from './locate';
import { AddPinButton } from '../../ui/pins';
import type { Day, Trip } from '../../model/schema';
import { LegPicker, LegSummary } from './LegPicker';
import { KINDS, legKind } from '../../logic/transport';
import { blankLeg, setStopDone } from '../../logic/stops';
import { fmtDate, localToday } from '../../model/util';
import { updateTrip } from '../../db/trips';
import { isReadOnly } from '../../sync/state';
import { dayViews, isSwapped, resetDays, swapDays, type DayView } from '../../logic/dayswap';
import { areaName, dirUrl, placeUrl, placesNear, shoppingNear, stopTarget, stopUrl } from '../../logic/itinerary';
import { tripHref } from '../../router';
import { shopLink } from '../../logic/shopping';
import { toast } from '../../ui/dialogs';
import { Fold } from '../../ui/Fold';
import { Linked } from '../../ui/Linked';
import { TicketCard } from './TicketTimes';
import { StatusTag } from '../bookings/StatusTag';
import { clockMinutes, travelBookings } from '../../logic/bookings';
import { timeOnDay } from '../../logic/bookingWhen';

const ext = { target: '_blank', rel: 'noopener' } as const;

/** "Train: JR Rapid..." -> heading "Train", body "JR Rapid..." */
function Option({ text }: { text: string }) {
  const c = text.indexOf(': ');
  return c > 0 && c < 30 ? <p><b>{text.slice(0, c)}</b><br />{text.slice(c + 2)}</p> : <p>{text}</p>;
}

export function DayPage({ trip, view, onEdit }: { trip: Trip; view: DayView; onEdit: () => void }) {
  const d = view.content;
  const n = view.slot + 1;
  const canEdit = !isReadOnly(trip.id);
  const empty = !d.stops.length && !d.title && !d.tips.length && !d.liveLinks.length;
  const [qedit, setQedit] = useState<string | null>(null);
  const [legOpen, setLegOpen] = useState<number | null>(null);
  // Compact: just times and names, for seeing the shape of the day while planning. Remembered on this phone.
  const [compact, setCompact] = useState(() => localStorage.getItem('tc.compactDay') === 'on');
  const toggleCompact = () => {
    setCompact(!compact);
    setUnfolded({});
    try { localStorage.setItem('tc.compactDay', compact ? 'off' : 'on'); } catch { /* fine */ }
  };
  // Open whenever a day is opened; folding it lasts while you are on that day.
  const [summary, setSummary] = useState(true);
  // Stops and the travel after them (keys 'leg:<stop>') opened or closed by hand.
  // Otherwise everything is open, except in the compact view and once done.
  const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});
  const setFold = (key: string, open: boolean) => setUnfolded((was) => ({ ...was, [key]: open }));
  useEffect(() => { setQedit(null); setLegOpen(null); setUnfolded({}); }, [d.id]);
  useEffect(() => setSummary(true), [view.slot]);
  // Ticking stops off is for the day itself (and after), not while planning ahead.
  const onTheDay = view.date <= localToday();
  const doneCount = d.stops.filter((s) => s.done).length;
  const tick = async (stopId: string, done: boolean) => {
    await saveDay(trip.id, d.id, (x) => setStopDone(x, stopId, done));
    // Ticking folds the stop, unticking opens it again. After saving, so the tick doesn't flicker.
    setUnfolded(({ [stopId]: _, ...rest }) => rest);
  };

  // Flights and trains sit among the stops by departure time (arrival, on the day after an overnight one): after the last stop that starts before it.
  // Bookings belong to dates, so use the date's own day id, not the moved plan.
  const tickets = travelBookings(trip, trip.days[view.slot].id);
  const ticketsAt = (k: number) =>
    tickets.filter((b) => {
      const dep = clockMinutes(timeOnDay(trip, b, trip.days[view.slot].id));
      let at = 0;
      if (dep !== null) d.stops.forEach((s, i) => { const m = clockMinutes(s.time); if (m !== null && m <= dep) at = i + 1; });
      return at === k;
    });
  const ticketItems = (k: number) => ticketsAt(k).map((b) => <li key={'tix-' + b.id} class="tix-at"><TicketCard trip={trip} b={b} /></li>);

  return (
    <>
      <div class="dayhero dh-card">
        <div class="dayhead">
          <DayTitle label={`Day ${n}`} note={` · ${fmtDate(view.date)}`} title={d.title} />
          {/* Lies over the title, so a tap anywhere on it folds the card. */}
          {(!empty || d.base || d.stay) && (
            <button type="button" class="dh-fold" aria-expanded={summary} onClick={() => setSummary(!summary)}>
              <span class="sr-only">Summary of Day {n}</span>
              {!summary && !empty && <WeatherGlance trip={trip} day={d} date={view.date} />}
              <span aria-hidden="true">{summary ? '▾' : '▸'}</span>
            </button>
          )}
        </div>
        {view.movedFrom && <span class="moved">Plan moved here from Day {view.movedFrom}</span>}
        {summary && (
          <>
            {d.base && <div class="meta">Base: {d.base}</div>}
            {d.stay && <div class="meta">Stay: {d.stay}</div>}
            {!empty && d.plan && <p class="dayplan">{d.plan}</p>}
            {!empty && <WeatherBox trip={trip} day={d} date={view.date} />}
          </>
        )}
      </div>
      {empty && tickets.map((b) => <TicketCard key={b.id} trip={trip} b={b} />)}

      {empty ? (
        <div class="placeholder">
          <p>Nothing planned for this day yet.</p>
          {qedit === 'new' ? (
            <StopForm trip={trip} dayId={d.id} stop={null} onDone={() => setQedit(null)} />
          ) : (
            <div class="btnrow" style="justify-content:center">
              <button type="button" class="primary" onClick={onEdit}>Plan this day</button>
              <button type="button" class="ghost" onClick={() => setQedit('new')}>Add one stop</button>
            </div>
          )}
        </div>
      ) : (
        <div class="grid">
          <div>
            <DayMap trip={trip} view={view} onEdit={onEdit} tools={<button type="button" class="ghost" onClick={toggleCompact}>{compact ? 'Expand' : 'Compact'}</button>} />
            {onTheDay && <p class="tl-count">{doneCount} of {d.stops.length} done</p>}
            <ol class={`tl${compact ? ' compact' : ''}`}>
              {d.stops.map((s, k) => {
                const href = stopUrl(s);
                const next = d.stops[k + 1];
                const l = d.legs[k];
                const open = unfolded[s.id] ?? !(compact || s.done);
                const legBrief = compact || !!(s.done && next?.done);
                const legShown = unfolded['leg:' + s.id] ?? !legBrief;
                const foldBtn = (
                  <button type="button" class="btn iconish st-fold" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} details of ${s.name}`} onClick={() => setFold(s.id, !open)}>{open ? '▾' : '▸'}</button>
                );
                const legBtn = next && (
                  <button type="button" class="legfold" aria-expanded={legShown} aria-label={`${legShown ? 'Hide' : 'Show'} travel details to ${next.name}`} onClick={() => setFold('leg:' + s.id, !legShown)}>{legShown ? '−' : '+'}</button>
                );
                const leave = next && l ? legLeaveBy(l.mode, l.duration, next.time, s.time) : null;
                return (
                  <Fragment key={s.id}>
                    {ticketItems(k)}
                    <li class={`stop${s.done ? ' done' : ''}${qedit === s.id ? ' editing' : ''}`}>
                      {qedit !== s.id && <TimeButton trip={trip} dayId={d.id} stop={s} />}
                      {qedit === s.id ? (
                        <StopForm trip={trip} dayId={d.id} stop={s} onDone={() => setQedit(null)} />
                      ) : !open ? (
                        // Folded: name only; opening it shows the rest, with ✎.
                        <div class="st-row">
                          {onTheDay && <label class="hit"><input type="checkbox" class="st-tick" checked={!!s.done} onChange={(e) => tick(s.id, e.currentTarget.checked)} aria-label={`Done: ${s.name}`} /></label>}
                          <h3><a href={href} {...ext}>{s.name}</a></h3>
                          {foldBtn}
                        </div>
                      ) : (
                        <div>
                          <div class="st-row">
                            {onTheDay && <label class="hit"><input type="checkbox" class="st-tick" checked={!!s.done} onChange={(e) => tick(s.id, e.currentTarget.checked)} aria-label={`Done: ${s.name}`} /></label>}
                            <h3><a href={href} {...ext}>{s.name}</a></h3>
                            {foldBtn}
                          </div>
                          {s.notes && <p>{s.notes}</p>}
                          <div class="links">
                            {s.geo && <a href={directionsTo(s.geo.lat, s.geo.lng)} {...ext}>Directions</a>}
                            {!s.geo && (
                              <AddPinButton
                                name={s.name}
                                onPin={async (c) => {
                                  await pinStop(trip.id, d.id, s.id, c);
                                  toast('Pin added');
                                }}
                              />
                            )}
                            <button type="button" class="btn iconish" onClick={() => setQedit(s.id)} aria-label={`Edit ${s.name}`}>✎</button>
                          </div>
                        </div>
                      )}
                    </li>
                    {next && (
                      <li class="leg" aria-label={`Travel to ${next.name}`}>
                        {legBrief && !legShown && legOpen !== k ? (
                          // Folded: one short line, or nothing if no way has been chosen.
                          l && (legKind(l) || l.mode || l.duration) ? (
                            <>
                              <span class="leg-mini">
                                {legKind(l) && <span aria-hidden="true">{KINDS[legKind(l) || 'walk'].icon}</span>} {l.mode} {l.duration && fmtDur(l.duration)}
                              </span>
                              {legBtn}
                            </>
                          ) : null
                        ) : legOpen === k ? (
                          <LegPicker from={s} to={next} leg={l ?? blankLeg()} onChange={(x) => saveLeg(trip.id, d.id, k, x)} onClose={() => setLegOpen(null)} />
                        ) : l && (l.mode || l.duration || l.how.length || l.travelMode) ? (
                          <>
                            {legKind(l) && <span aria-hidden="true">{KINDS[legKind(l) || 'walk'].icon}</span>}
                            {l.mode && <b>{l.mode}</b>}
                            {l.duration && <span>{fmtDur(l.duration)}</span>}
                            {leave !== null && <span class="leave">Leave by {fmtClock(leave)}</span>}
                            {legBtn}
                            {legShown && (
                              <>
                                {l.how.length === 1 && <span>{l.how[0]}</span>}
                                {l.how.length > 1 && <div class="opts">{l.how.map((o, i) => <Option key={i} text={o} />)}</div>}
                              </>
                            )}
                          </>
                        ) : (
                          <button type="button" class="lp-open" onClick={() => setLegOpen(k)} aria-label={`Ways to get to ${next.name}`}>
                            <LegSummary from={s} to={next} leg={l} />
                            <span class="lp-more" aria-hidden="true">›</span>
                          </button>
                        )}
                        {legShown && legOpen !== k && (
                          <div class="leg-acts">
                            {l?.travelMode && <a href={dirUrl(stopTarget(s), stopTarget(next), l.travelMode)} {...ext}>Directions</a>}
                            {l && (l.mode || l.duration || l.how.length > 0 || l.travelMode) && (
                              <button type="button" class="link" onClick={() => setLegOpen(k)} aria-label={`Other ways to get to ${next.name}`}>Other ways</button>
                            )}
                            {canEdit && qedit !== 'after:' + s.id && (
                              <button type="button" class="link" aria-label={`Add a stop between ${s.name} and ${next.name}`} onClick={() => setQedit('after:' + s.id)}>+ Add stop</button>
                            )}
                          </div>
                        )}
                      </li>
                    )}
                    {qedit === 'after:' + s.id && (
                      <li><StopForm trip={trip} dayId={d.id} stop={null} after={s.id} onDone={() => setQedit(null)} /></li>
                    )}
                  </Fragment>
                );
              })}
              {ticketItems(d.stops.length)}
            </ol>
            {qedit === 'new' ? (
              <StopForm trip={trip} dayId={d.id} stop={null} onDone={() => setQedit(null)} />
            ) : (
              <button type="button" class="ghost addstop" onClick={() => setQedit('new')}>+ Add a stop</button>
            )}
            <p class="hint">Tap a name to open it in Google Maps, a time to change it, the arrow to open or fold a stop, or ✎ to edit it.</p>
          </div>
          <div class="side">
            <OnTheDay trip={trip} view={view} />
            {d.liveLinks.length > 0 && (
              <Fold name="td-check" title="Check on the day">
                <div class="links">{d.liveLinks.map((l, i) => <a key={i} href={l.url} {...ext}>{l.label}</a>)}</div>
              </Fold>
            )}
            <NearbyPlaces trip={trip} view={view} />
            <NearbyShopping trip={trip} view={view} />
            {d.infoBoxes.map((b, i) => (
              <div class="box" key={i}>
                {b.title && <h3>{b.title}</h3>}
                <div class="body">{b.body.split(/\n{2,}/).map((p, k) => <p key={k}>{p}</p>)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {trip.days.length > 1 && <div class="swapwrap"><Swap trip={trip} view={view} /></div>}
    </>
  );
}

/** Bookings and tips for the day, in one box that folds away. */
function OnTheDay({ trip, view }: { trip: Trip; view: DayView }) {
  const d = view.content;
  // Bookings belong to dates, so use the date's own day id, not the moved plan.
  const bs = trip.bookings.filter((b) => b.dayIds.includes(trip.days[view.slot].id));
  const todo = bs.filter((b) => b.status === 'todo').length;
  const buy = bs.filter((b) => b.status === 'buy').length;
  return (
    <Fold name="onday" title="On the day" extra={[bs.length && `${bs.length} booking${bs.length === 1 ? '' : 's'}`, todo && `${todo} to book`, buy && `${buy} to buy`].filter(Boolean).join(' · ')}>
      <div class="sub">
        <h4>Bookings</h4>
        {bs.length ? (
          <ul>
            {bs.map((b) => (
              <li key={b.id}>
                <a href={tripHref(trip.id, 'bookings', b.id)}><b>{b.title}</b></a>{' '}<StatusTag status={b.status} />
                {b.details && <><br /><span><Linked text={b.details} /></span></>}
                {b.ref && <><br />Ref: <b>{b.ref}</b></>}
              </li>
            ))}
          </ul>
        ) : (
          <p class="empty">No bookings on this day.</p>
        )}
      </div>
      <GoodToKnow trip={trip} dayId={d.id} tips={d.tips} />
    </Fold>
  );
}

/** Tips for the day, edited in place: one per line. */
function GoodToKnow({ trip, dayId, tips }: { trip: Trip; dayId: string; tips: string[] }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  useEffect(() => setEditing(false), [dayId]);
  const open = () => {
    setText(tips.join('\n'));
    setEditing(true);
  };
  const save = async (e: Event) => {
    e.preventDefault();
    const next = text.split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 40);
    await updateTrip(trip.id, (t) => {
      const day = t.days.find((x) => x.id === dayId);
      if (day) day.tips = next;
    });
    toast('Saved');
    setEditing(false);
  };
  return (
    <div class="sub">
      <div class="boxhead">
        <h4>Good to know</h4>
        {!editing && <button type="button" class="btn iconish" aria-label="Edit Good to know" onClick={open}>✎</button>}
      </div>
      {editing ? (
        <form onSubmit={save}>
          <label class="hint" for={`gtk-${dayId}`}>One tip per line.</label>
          <textarea id={`gtk-${dayId}`} rows={Math.max(4, tips.length + 2)} value={text} onInput={(e) => setText(e.currentTarget.value)}
            placeholder={'e.g. Museums are closed on Mondays\nCarry cash for the market'} />
          <div class="btnrow">
            <button class="primary" type="submit">Save</button>
            <button class="ghost" type="button" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      ) : tips.length ? (
        <ul>{tips.map((t, i) => <li key={i}>{t}</li>)}</ul>
      ) : (
        <button type="button" class="ghost" onClick={open}>+ Add a tip</button>
      )}
    </div>
  );
}

type PinKind = 'stop' | 'food' | 'sight' | 'shop' | 'other';
const PIN_KINDS: [PinKind, string, string][] = [
  ['stop', 'Stops', '#c8102e'],
  ['food', 'Food', KIND_COLOR.food],
  ['sight', 'Sights', KIND_COLOR.sight],
  ['shop', 'Shops', KIND_COLOR.shop],
  ['other', 'Others', KIND_COLOR.other],
];

/** The kinds of pin hidden on day maps. Remembered on this device. */
function readHiddenPins(): PinKind[] {
  try {
    const v = JSON.parse(localStorage.getItem('tc.dayPins') ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** The button on the day map that opens a list of which kinds of pin to show. */
function PinPicker({ counts, hidden, onChange }: { counts: Record<PinKind, number>; hidden: PinKind[]; onChange: (hidden: PinKind[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // A tap anywhere else closes the list.
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);
  const kinds = PIN_KINDS.filter(([k]) => counts[k] > 0);
  const off = kinds.filter(([k]) => hidden.includes(k)).length;
  return (
    <div class="pinpick" ref={box}>
      <button type="button" class="roundbtn" aria-expanded={open} aria-label={off ? `Filter: ${off} hidden` : 'Filter'} title="Filter" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 4H15M3.5 8H12.5M6 12H10" /></svg>
        {off > 0 && <span class="off" aria-hidden="true">{off}</span>}
      </button>
      {open && (
        <div class="pinopts" role="group" aria-labelledby="pinopts-h">
          <p id="pinopts-h">Show on map</p>
          {kinds.map(([k, label, color]) => (
            <label key={k}>
              <input type="checkbox" checked={!hidden.includes(k)} onChange={(e) => onChange(e.currentTarget.checked ? hidden.filter((x) => x !== k) : [...hidden, k])} />
              <i style={{ background: color }} aria-hidden="true" />{label} <small>{counts[k]}</small>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function DayMap({ trip, view, onEdit, tools }: { trip: Trip; view: DayView; onEdit?: () => void; tools?: ComponentChildren }) {
  const d = view.content;
  const [show, setShow] = useState(() => localStorage.getItem('tc.dayMap') !== 'off');
  const [hidden, setHidden] = useState(readHiddenPins);
  const [busy, setBusy] = useState(false);
  const missing = d.stops.filter(needsLookup);

  const pins = useMemo(() => {
    const pts: Record<PinKind, MapPoint[]> = { stop: [], food: [], sight: [], shop: [], other: [] };
    d.stops.forEach((s, k) => {
      if (!s.geo) return;
      pts.stop.push({
        id: s.id,
        lat: s.geo.lat,
        lng: s.geo.lng,
        kind: 'stop',
        badge: String(k + 1),
        title: `${k + 1}. ${s.name}`,
        subtitle: s.time,
        links: [
          { label: 'Directions', href: directionsTo(s.geo.lat, s.geo.lng) },
          { label: 'Google Maps', href: stopUrl(s) },
        ],
      });
    });
    for (const c of ['food', 'sight', 'shop', 'other'] as const) {
      for (const p of placesNear(trip, d, c)) {
        const pt = placePoint(trip, p, true);
        if (pt) pts[c].push(pt);
      }
    }
    return pts;
  }, [d, trip.places]);
  const allPins = useMemo(() => PIN_KINDS.flatMap(([k]) => pins[k]), [pins]);
  const points = useMemo(() => PIN_KINDS.flatMap(([k]) => (hidden.includes(k) ? [] : pins[k])), [pins, hidden]);
  const counts = { stop: pins.stop.length, food: pins.food.length, sight: pins.sight.length, shop: pins.shop.length, other: pins.other.length };
  const choosePins = (next: PinKind[]) => {
    setHidden(next);
    try { localStorage.setItem('tc.dayPins', JSON.stringify(next)); } catch { /* fine */ }
  };

  const toggle = () => {
    localStorage.setItem('tc.dayMap', show ? 'off' : 'on');
    setShow(!show);
  };

  const find = async () => {
    if (!navigator.onLine) return toast('Finding stops needs internet.');
    setBusy(true);
    try {
      const { found, missedIds } = await locateDay(trip.id, view.content.id);
      if (missedIds.length) await offerStopPins(trip.id, view.content.id, missedIds);
      else toast(`Found ${found} on the map`);
    } catch {
      toast('Couldn’t reach OpenStreetMap.');
    } finally {
      setBusy(false);
    }
  };

  const mapBtn = (cls: string) => <button type="button" class={cls} aria-expanded={show} onClick={toggle}>{show ? 'Hide map' : 'Show map'}</button>;
  const findBtn = (cls: string) => missing.length > 0 && (
    <button type="button" class={cls} onClick={find} disabled={busy}>
      {busy ? 'Finding…' : `Find ${missing.length} stop${missing.length === 1 ? '' : 's'} on the map`}
    </button>
  );

  if (!d.stops.length)
    return onEdit ? <div class="viewbtns daybtns"><button type="button" class="ghost" onClick={onEdit}>Edit day</button></div> : null;
  return (
    <div class="daymap">
      {onEdit ? (
        <>
          <div class="viewbtns daybtns">
            <button type="button" class="ghost" onClick={onEdit}>Edit day</button>
            {mapBtn('ghost')}
            {tools}
          </div>
          {findBtn('ghost findstops')}
        </>
      ) : (
        <div class="daymap-bar">{mapBtn('btn')}{findBtn('btn')}</div>
      )}
      {show && Object.values(counts).some((n) => n > 0) && (
        <div class={`pinmap${onEdit ? ' low' : ''}`}>
          <TripMap height={onEdit ? 220 : 280} points={points} line label={`Map of day ${view.slot + 1}`} area={allPins} />
          <PinPicker counts={counts} hidden={hidden} onChange={choosePins} />
        </div>
      )}
    </div>
  );
}

const GROUPS: [PlaceKind, string][] = [['food', 'Restaurants'], ['sight', 'Sights'], ['shop', 'Shops'], ['other', 'Others']];

const nearbyGroups = (trip: Trip, d: Day) =>
  GROUPS.map(([c, label]) => [label, placesNear(trip, d, c)] as const).filter(([, ps]) => ps.length);
const nearbyMaps = (trip: Trip, d: Day) => trip.mapLists.filter((m) => m.dayIds.includes(d.id));

export const nearbyCount = (trip: Trip, d: Day) => nearbyGroups(trip, d).reduce((n, [, ps]) => n + ps.length, 0);
export const hasNearbyPlaces = (trip: Trip, d: Day) => trip.places.length > 0 || nearbyMaps(trip, d).length > 0;

function NearbyPlaces({ trip, view }: { trip: Trip; view: DayView }) {
  const d = view.content;
  if (!hasNearbyPlaces(trip, d)) return null;
  return (
    <Fold name="placesnear" class="gm" title="From your Google Maps near today" extra={nearbyCount(trip, d) || ''}>
      <NearbyPlacesList trip={trip} view={view} />
    </Fold>
  );
}

/** Saved places in the day's areas, without a box around them (also used on Today). */
export function NearbyPlacesList({ trip, view }: { trip: Trip; view: DayView }) {
  const maps = nearbyMaps(trip, view.content);
  const groups = nearbyGroups(trip, view.content);
  return (
    <>
      {maps.length > 0 && (
        <div class="links" style="margin:0 0 8px">
          {maps.map((m, i) => <a key={i} href={m.url} {...ext}>Open map: {m.name}</a>)}
        </div>
      )}
      {groups.length ? (
        groups.map(([label, ps]) => (
          <div key={label}>
            <h4>{label} ({ps.length})</h4>
            <ul>
              {ps.slice(0, 12).map((p) => (
                <li key={p.id}>
                  <a href={placeUrl(trip, p)} {...ext}>{p.name}</a> <span class="tag">{areaName(trip, p.areaId)}</span>
                  {p.visited && <> <span class="tag">Been</span></>}
                </li>
              ))}
            </ul>
            {ps.length > 12 && <p class="empty">+{ps.length - 12} more in <a href={tripHref(trip.id, 'places')}>Places</a></p>}
          </div>
        ))
      ) : (
        <p class="empty">None of your saved places are in today’s areas.</p>
      )}
    </>
  );
}

function NearbyShopping({ trip, view }: { trip: Trip; view: DayView }) {
  if (!trip.shopping.items.length) return null;
  return (
    <Fold name="shopnear" class="hot" title="On your shopping list near today" extra={shoppingNear(trip, view.content).length || ''}>
      <NearbyShoppingList trip={trip} view={view} />
    </Fold>
  );
}

/** The shopping list for the day's areas, without a box around it (also used on Today). */
export function NearbyShoppingList({ trip, view }: { trip: Trip; view: DayView }) {
  const d = view.content;
  const near = shoppingNear(trip, d);
  return (
    <>
      {near.length ? (
        <ul>
          {near.map((it) => (
            <li key={it.id}>
              <b>{it.name}</b> — {it.areaIds.filter((a) => d.areaIds.includes(a)).map((a) => areaName(trip, a)).join(', ')}
              {it.shops.length > 0 && (
                <div class="shops">
                  {it.shops.map((s) => <a key={s.id} class="shopchip" href={shopLink(trip, s)} target="_blank" rel="noopener">🛍️ {s.name || s.mapQuery}</a>)}
                </div>
              )}
              {it.note && <><br /><span class="tag">{it.note}</span></>}
            </li>
          ))}
        </ul>
      ) : (
        <p class="empty">Nothing on your list for today’s areas.</p>
      )}
      <a class="btn" href={tripHref(trip.id, 'shopping')}>Shopping list</a>
    </>
  );
}

export function Swap({ trip, view }: { trip: Trip; view: DayView }) {
  const views = dayViews(trip);
  const others = views.filter((v) => v.slot !== view.slot);
  const [target, setTarget] = useState(String(others[0]?.slot ?? ''));
  if (!others.length) return null;
  const sel = others.some((o) => String(o.slot) === target) ? target : String(others[0].slot);
  const swapped = isSwapped(trip);
  const doSwap = async () => {
    const b = Number(sel);
    await updateTrip(trip.id, (t) => swapDays(t, view.slot, b));
    toast(`Swapped Day ${view.slot + 1} and Day ${b + 1}`);
  };
  const reset = async () => {
    await updateTrip(trip.id, (t) => resetDays(t));
    toast('Original order restored');
  };
  return (
    <Fold name="swap" startClosed title="Weather or sore legs?" extra={swapped ? 'Days swapped' : 'Swap days'}>
      <p class="empty" style="margin-bottom:8px">Swap today’s plan with another day. Dates and bookings stay put.</p>
      <div class="btnrow">
        <select aria-label="Swap with" style="width:auto;max-width:100%" value={sel} onChange={(e) => setTarget(e.currentTarget.value)}>
          {others.map((o) => (
            <option key={o.slot} value={o.slot}>Day {o.slot + 1}{o.content.title ? `: ${o.content.title}` : ''}</option>
          ))}
        </select>
        <button type="button" class="primary" onClick={doSwap}>Swap</button>
        {swapped && <button type="button" class="ghost" onClick={reset}>Reset order</button>}
      </div>
      <p class="note">Rebook any transport or lessons affected by the change.</p>
    </Fold>
  );
}
