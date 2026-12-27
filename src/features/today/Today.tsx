import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Leg, Stop, Trip } from '../../model/schema';
import { fmtDate } from '../../model/util';
import { tripHref } from '../../router';
import { dirUrl, shoppingNear, stopTarget, stopUrl } from '../../logic/itinerary';
import { bookingsOn, dayProgress, fmtClock, fmtDur, fmtUntil, legLeaveBy, nowMinutes, planDone, tripPhase } from '../../logic/today';
import { DayTitle, TodayBooking, TomorrowWeather, WeatherBox, WeatherGlance } from './Extras';
import { RunningLate } from './RunningLate';
import { StopForm, TimeButton, saveDay, saveLeg } from '../itinerary/QuickStop';
import { blankLeg, isTonightStay, setStopDone, tonightStay } from '../../logic/stops';
import { isReadOnly } from '../../sync/state';
import { isDemo, startDemoNow } from '../trips/actions';
import { packProgress } from '../../logic/packing';
import type { DayView } from '../../logic/dayswap';
import { directionsTo } from '../../ui/map/types';
import { LegPicker, LegSummary } from '../itinerary/LegPicker';
import { KINDS, legKind } from '../../logic/transport';
import { Checklist } from '../itinerary/Overview';
import { Fold } from '../../ui/Fold';
import { PageHead } from '../../ui/PageHead';
import { DayMap, NearbyPlacesList, NearbyShoppingList, hasNearbyPlaces, nearbyCount } from '../itinerary/DayPage';

const ext = { target: '_blank', rel: 'noopener' } as const;

/** Re-render every half minute so "in 12 min" stays true. */
function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    const vis = () => document.visibilityState === 'visible' && setNow(new Date());
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
  return now;
}

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function Today({ trip }: { trip: Trip }) {
  const now = useClock();
  const date = localDate(now);
  const phase = tripPhase(trip, date);

  if (phase.kind === 'before') return <BeforeTrip trip={trip} date={date} daysToGo={phase.daysToGo} />;
  if (phase.kind === 'after') return <AfterTrip trip={trip} date={date} />;
  return <DuringTrip trip={trip} view={phase.view} tomorrow={phase.tomorrow} nowMin={nowMinutes(now)} />;
}

/** The same header as every other section: today's date, and a button on the right. */
const Head = ({ date, action }: { date: string; action?: ComponentChildren }) => (
  <PageHead tab="today" title="Today" id="td-h" fact={fmtDate(date)} action={action} />
);

function DuringTrip({ trip, view, tomorrow, nowMin }: { trip: Trip; view: DayView; tomorrow: DayView | null; nowMin: number }) {
  const d = view.content;
  const n = view.slot + 1;
  /** Adding a stop after this one (a stop id, or '' for the start of the day). Kept here so the clock moving on doesn't close the form. */
  const [addAfter, setAddAfter] = useState<string | null>(null);
  // Open whenever Today is opened, as on the day's page.
  const [summary, setSummary] = useState(true);
  const p = dayProgress(d.stops, nowMin);
  const bookings = bookingsOn(trip, view.slot);
  const nextStop = p.next >= 0 ? d.stops[p.next] : null;
  const nowStop = p.current >= 0 ? d.stops[p.current] : null;
  const leg = p.current >= 0 && nextStop ? d.legs[p.current] : undefined;
  const leave = leg && nextStop ? legLeaveBy(leg.mode, leg.duration, nextStop.time, nowStop?.time) : null;
  // View-only members can't change the plan, so they don't get the buttons that do.
  const canEdit = !isReadOnly(trip.id);
  const nowOpen = !!nowStop && !nowStop.done;
  const finished = planDone(d.stops, p);
  const stay = tonightStay(trip, view);
  const isStay = (s: Stop | null) => !!s && !!stay && isTonightStay(s, stay, d.stay);
  // Still at (or on the way to) tonight's hotel as the last stop: it's already on screen as Now.
  const tonight = stay && !nextStop && !(nowOpen && isStay(nowStop)) && (
    <div class="td-tonight">
      <p class="td-label">Tonight</p>
      <p class="td-stay">{stay.name}</p>
      <div class="btnrow">
        <a class="primary btnlink" href={dirTo(stay.target)} aria-label={`Back to hotel: directions to ${stay.name}`} {...ext}>Back to hotel</a>
      </div>
    </div>
  );

  return (
    <section aria-labelledby="td-h" class="today">
      <Head date={view.date} action={<a class="btn" href={tripHref(trip.id, 'itinerary', String(n))}>Full day</a>} />
      {/* The same card as on the day's page: a tap on the title folds it. */}
      <div class="dayhero dh-card">
        <div class="dayhead">
          <DayTitle label={`Day ${n}`} note={d.base && ` · ${d.base}`} title={d.title} />
          <button type="button" class="dh-fold" aria-expanded={summary} onClick={() => setSummary(!summary)}>
            <span class="sr-only">Summary of Day {n}</span>
            {!summary && <WeatherGlance trip={trip} day={d} date={view.date} />}
            <span aria-hidden="true">{summary ? '▾' : '▸'}</span>
          </button>
        </div>
        {summary && d.stay && <div class="meta">Stay: {d.stay}</div>}
        {summary && <WeatherBox trip={trip} day={d} date={view.date} />}
      </div>

      {!d.stops.length ? (
        <>
          <div class="placeholder">
            <p>Nothing planned for today.</p>
            {canEdit && <a class="primary btnlink" href={tripHref(trip.id, 'itinerary', String(n))}>Plan today</a>}
          </div>
          {tonight && <div class="nextup done">{tonight}</div>}
        </>
      ) : (
        <div class={`nextup${finished ? ' done' : ''}`} aria-live="polite">
          {finished && <p class="td-label">Today’s plan is done</p>}
          {nowStop && !nowOpen && (
            <div class="td-past">
              {canEdit ? <DoneTick key={nowStop.id} trip={trip} dayId={d.id} stop={nowStop} /> : <span aria-hidden="true">✓</span>}
              <StopName stop={nowStop} />
            </div>
          )}
          {nowOpen && (
            <div class="td-now">
              <p class="td-label">{nextStop ? 'Now' : 'Now · last stop today'}</p>
              <div class="st-row">
                {canEdit && <DoneTick key={nowStop.id} trip={trip} dayId={d.id} stop={nowStop} />}
                <h3><StopName stop={nowStop} /></h3>
              </div>
              <p class="td-when"><StopTime trip={trip} dayId={d.id} stop={nowStop} canEdit={canEdit} /></p>
              {nowStop.notes && <p class="td-notes">{nowStop.notes}</p>}
              <div class="btnrow">
                <a class="btn" href={directionsHref(nowStop)} aria-label={`Directions to ${nowStop.name}`} {...ext}>Directions</a>
              </div>
            </div>
          )}
          {/* Between the two stops, as on the day's page: how to get there, or a stop to add on the way. */}
          {nowStop && (
            <div class={nextStop ? 'td-between' : ''}>
              {nextStop && <HowToGetThere key={nowStop.id + '>' + nextStop.id} from={nowStop} to={nextStop} leg={leg} onChange={canEdit ? (x) => saveLeg(trip.id, d.id, p.current, x) : undefined} />}
              {leave !== null && (
                <p class="td-leave">Leave by {fmtClock(leave)}{leave > nowMin ? ` · ${fmtUntil(leave - nowMin)}` : ' · now'}</p>
              )}
              <div class="btnrow">
                {canEdit && addAfter === null && <button type="button" class="btn" onClick={() => setAddAfter(nowStop.id)}>+ Add a stop</button>}
                {/* Not when you're at the hotel or going there next; once the day is done it's under Tonight. */}
                {!nowOpen && nextStop && stay && !isStay(nowStop) && !isStay(nextStop) && (
                  <a class="btn" href={dirTo(stay.target)} aria-label={`Back to hotel: directions to ${stay.name}`} {...ext}>Back to hotel</a>
                )}
              </div>
            </div>
          )}
          {addAfter !== null && canEdit && <StopForm key={'add-' + addAfter} trip={trip} dayId={d.id} stop={null} after={addAfter} onDone={() => setAddAfter(null)} />}
          {nextStop && (
            <div class="td-next">
              <p class="td-label">{nowStop ? 'Next' : 'First stop'}</p>
              <div class="st-row">
                {/* One box to tick at a time: on Now until it's ticked off, then here. */}
                {canEdit && !nowOpen && <DoneTick key={nextStop.id} trip={trip} dayId={d.id} stop={nextStop} />}
                <h3><StopName stop={nextStop} /></h3>
              </div>
              <p class="td-when">
                <StopTime trip={trip} dayId={d.id} stop={nextStop} canEdit={canEdit} />
                {p.minutesUntil !== null && <span>{fmtUntil(p.minutesUntil)}</span>}
              </p>
              {nextStop.notes && <p class="td-notes">{nextStop.notes}</p>}
              <div class="btnrow">
                <a class="primary btnlink" href={nowStop && leg?.travelMode ? dirUrl(stopTarget(nowStop), stopTarget(nextStop), leg.travelMode) : directionsHref(nextStop)} aria-label={`Directions to ${nextStop.name}`} {...ext}>
                  Directions
                </a>
                {canEdit && !nowStop && addAfter === null && <button type="button" class="btn" onClick={() => setAddAfter('')}>+ Add a stop before this</button>}
              </div>
            </div>
          )}
          {nextStop && <Later stops={d.stops} from={p.next + 1} />}
          {canEdit && <RunningLate key={d.id} trip={trip} dayId={d.id} stops={d.stops} next={p.next} here={nowOpen ? p.current : -1} />}
          {tonight}
        </div>
      )}
      <div class="grid">
        <DayMap trip={trip} view={view} />
        <div class="side">
          {bookings.length > 0 && (
            <Fold name="td-bookings" title="Today’s tickets and bookings" extra={bookings.length}>
              <div class="td-bookings">
                {bookings.map((b) => (
                  <TodayBooking key={b.id} trip={trip} b={b} dayId={trip.days[view.slot].id} />
                ))}
              </div>
            </Fold>
          )}
          <NearToday trip={trip} view={view} />
          {tomorrow && <Tomorrow trip={trip} view={tomorrow} />}
        </div>
      </div>
      {p.next < 0 && <DemoToday trip={trip} again />}
    </section>
  );
}

/** Directions from wherever you are. */
const dirTo = (target: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}`;

const directionsHref = (s: Stop) =>
  s.geo ? directionsTo(s.geo.lat, s.geo.lng) : dirTo(stopTarget(s));

/** A stop's time: tap to change it, or plain text for view-only members. */
function StopTime({ trip, dayId, stop, canEdit }: { trip: Trip; dayId: string; stop: Stop; canEdit: boolean }) {
  // Keyed by stop, so a time still settling in the picker is saved to its own stop.
  return canEdit ? <TimeButton key={stop.id} trip={trip} dayId={dayId} stop={stop} /> : stop.time ? <b>{stop.time}</b> : null;
}

/** The name opens the place in Google Maps, as on the day's page. */
const StopName = ({ stop }: { stop: Stop }) => <a class="td-name" href={stopUrl(stop)} {...ext}>{stop.name}</a>;

/** The way chosen to the next stop, with a tap to choose another (view-only members just see it). */
function HowToGetThere({ from, to, leg, onChange }: { from: Stop; to: Stop; leg: Leg | undefined; onChange?: (leg: Leg) => void }) {
  const [open, setOpen] = useState(false);
  if (open && onChange) return <LegPicker from={from} to={to} leg={leg ?? blankLeg()} onChange={onChange} onClose={() => setOpen(false)} />;
  const kind = leg && legKind(leg);
  const mode = leg?.mode || (kind ? KINDS[kind].label : '');
  const chosen = !!(mode || leg?.duration);
  const way = chosen && (
    <>
      {kind && <span aria-hidden="true">{KINDS[kind].icon}</span>}
      {mode && <b>{mode}</b>}
      {leg?.duration && <span>{fmtDur(leg.duration)}</span>}
    </>
  );
  return (
    <div class="td-leg">
      {onChange ? (
        <button type="button" class="lp-open" onClick={() => setOpen(true)} aria-label={chosen ? `${[mode, leg?.duration].filter(Boolean).join(', ')}: change how you get to ${to.name}` : `Ways to get to ${to.name}`}>
          {way ? <>{way}<span class="lp-label">· Change</span></> : <LegSummary from={from} to={to} leg={leg} />}
          <span class="lp-more" aria-hidden="true">›</span>
        </button>
      ) : way && <p class="td-way">{way}</p>}
      {leg?.how[0] && <p>{leg.how[0]}</p>}
    </div>
  );
}

/** The same tick box as on the day's page. Key it by stop, so a tick never carries over to the next one. */
function DoneTick({ trip, dayId, stop }: { trip: Trip; dayId: string; stop: Stop }) {
  const set = (done: boolean) => saveDay(trip.id, dayId, (x) => setStopDone(x, stop.id, done));
  return (
    <label class="hit">
      <input
        type="checkbox"
        class="st-tick"
        checked={!!stop.done}
        aria-label={`Done: ${stop.name}`}
        onChange={(e) => set(e.currentTarget.checked)}
      />
    </label>
  );
}

function Later({ stops, from }: { stops: Stop[]; from: number }) {
  const rest = stops.slice(from);
  if (!rest.length) return null;
  return (
    <details class="td-later">
      <summary>Later today ({rest.length})</summary>
      <ol>
        {rest.map((s) => (
          <li key={s.id}>{s.time && <time>{s.time}</time>} <StopName stop={s} /></li>
        ))}
      </ol>
    </details>
  );
}

/** Saved places, then shopping, in today's areas. Its own box, so the Full day page's boxes keep their own folding. */
function NearToday({ trip, view }: { trip: Trip; view: DayView }) {
  const d = view.content;
  const places = hasNearbyPlaces(trip, d);
  const shopping = trip.shopping.items.length > 0;
  if (!places && !shopping) return null;
  const nPlaces = nearbyCount(trip, d);
  const nBuy = shoppingNear(trip, d).length;
  const extra = [nPlaces && `${nPlaces} place${nPlaces === 1 ? '' : 's'}`, nBuy && `${nBuy} to buy`].filter(Boolean).join(' · ');
  return (
    <Fold name="td-near" startClosed title="Near today" extra={extra || 'nothing saved'}>
      {places && <div class="sub"><NearbyPlacesList trip={trip} view={view} /></div>}
      {shopping && (
        <div class="sub">
          <h4>On your shopping list</h4>
          <NearbyShoppingList trip={trip} view={view} />
        </div>
      )}
    </Fold>
  );
}

function Tomorrow({ trip, view }: { trip: Trip; view: DayView }) {
  const d = view.content;
  const first = d.stops[0];
  const bs = bookingsOn(trip, view.slot);
  return (
    <Fold name="td-tomorrow" class="td-tomorrow" startClosed title="Tomorrow" extra={first ? [first.time, first.name].filter(Boolean).join(' ') : d.title || undefined}>
      <h4>Day {view.slot + 1}{d.title ? `: ${d.title}` : ''}</h4>
      <p>
        {fmtDate(view.date, { weekday: 'long', day: 'numeric', month: 'long' })}
        {d.base && ` · ${d.base}`}
      </p>
      {first && <p>First: <b>{first.name}</b>{first.time && ` at ${first.time}`}</p>}
      <TomorrowWeather trip={trip} day={d} date={view.date} />
      {d.international && <p class="intl">{d.international}</p>}
      {bs.length > 0 && <p>Bookings: {bs.map((b) => b.title).join(', ')}</p>}
      <a class="btn" href={tripHref(trip.id, 'itinerary', String(view.slot + 1))}>See tomorrow</a>
    </Fold>
  );
}

/** Before the trip: how much is left to pack, per person. */
function PackingLine({ trip }: { trip: Trip }) {
  if (!trip.packing.items.length) return null;
  const all = packProgress(trip);
  const left = all.total - all.done;
  const per = trip.travellers.length > 1
    ? trip.travellers.map((t) => { const p = packProgress(trip, t.id); return `${t.name} ${p.done}/${p.total}`; }).join(' · ')
    : '';
  return (
    <Fold name="td-packing" title={<>🧳 Packing: {left ? `${left} left` : 'all packed'}</>} extra={per || undefined}>
      <a class="btn" href={tripHref(trip.id, 'packing')}>Packing list</a>
    </Fold>
  );
}

/** On the demo trip: make Day 1 happen now, to try this screen. */
function DemoToday({ trip, again = false }: { trip: Trip; again?: boolean }) {
  if (!isDemo(trip)) return null;
  return (
    <div class="box">
      <h3>{again ? 'Try it again' : 'Try the Today screen'}</h3>
      <p>
        {again
          ? 'Move the demo’s Day 1 to now to see the next stop, leave-by time and running-late buttons.'
          : 'Make the demo’s Day 1 today, with its times moved so the next stop is about 20 minutes away. Bookings move with it.'}
      </p>
      <button type="button" class="primary" onClick={() => startDemoNow(trip)}>{again ? 'Restart Day 1 now' : 'Start the demo now'}</button>
    </div>
  );
}

function BeforeTrip({ trip, date, daysToGo }: { trip: Trip; date: string; daysToGo: number }) {
  const first = trip.days[0];
  return (
    <section aria-labelledby="td-h" class="today">
      <Head date={date} />
      <div class="nextup">
        <p class="td-label">Your trip starts</p>
        <h3>
          {daysToGo === 1 ? 'Tomorrow' : `In ${daysToGo} days`}
        </h3>
        <p class="td-when"><b>{fmtDate(trip.startDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</b></p>
        {first && (first.title || first.international) && (
          <p class="td-notes">Day 1: {first.title || first.international}</p>
        )}
        <div class="btnrow">
          <a class="primary btnlink" href={tripHref(trip.id, 'itinerary', 'overview')}>Trip overview</a>
          <a class="btn" href={tripHref(trip.id, 'bookings')}>Bookings</a>
        </div>
      </div>
      <Checklist trip={trip} fold="todo" />
      <PackingLine trip={trip} />
      <p class="hint">During the trip this screen shows where you’re going next, today’s tickets and a map.</p>
      <DemoToday trip={trip} />
    </section>
  );
}

function AfterTrip({ trip, date }: { trip: Trip; date: string }) {
  return (
    <section aria-labelledby="td-h" class="today">
      <Head date={date} />
      <div class="nextup done">
        <p class="td-label">Welcome home</p>
        <h3>{trip.name} is complete</h3>
        <p class="td-notes">Settle up the shared costs, then export the trip to keep a copy.</p>
        <div class="btnrow">
          <a class="primary btnlink" href={tripHref(trip.id, 'expenses')}>Settle up</a>
          <a class="btn" href={tripHref(trip.id, 'settings')}>Export trip</a>
        </div>
      </div>
      <DemoToday trip={trip} />
    </section>
  );
}
