import { useEffect, useState } from 'preact/hooks';
import type { Stop, Trip } from '../../model/schema';
import { fmtDate } from '../../model/util';
import { tripHref } from '../../router';
import { dirUrl, stopTarget, stopUrl } from '../../logic/itinerary';
import { bookingsOn, dayProgress, fmtClock, fmtDur, fmtUntil, legLeaveBy, nowMinutes, tripPhase } from '../../logic/today';
import { Converter, TodayBooking, TomorrowWeather, WeatherBox } from './Extras';
import { RunningLate } from './RunningLate';
import { TimeButton, saveDay } from '../itinerary/QuickStop';
import { setStopDone } from '../../logic/stops';
import { toast } from '../../ui/dialogs';
import { isDemo, startDemoNow } from '../trips/actions';
import { packProgress } from '../../logic/packing';
import type { DayView } from '../../logic/dayswap';
import { directionsTo } from '../../ui/map/types';
import { Checklist } from '../itinerary/Overview';
import { Fold } from '../../ui/Fold';
import { DayMap, NearbyPlaces, NearbyShopping } from '../itinerary/DayPage';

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
  const phase = tripPhase(trip, localDate(now));

  if (phase.kind === 'before') return <BeforeTrip trip={trip} daysToGo={phase.daysToGo} />;
  if (phase.kind === 'after') return <AfterTrip trip={trip} />;
  return <DuringTrip trip={trip} view={phase.view} tomorrow={phase.tomorrow} nowMin={nowMinutes(now)} />;
}

function DuringTrip({ trip, view, tomorrow, nowMin }: { trip: Trip; view: DayView; tomorrow: DayView | null; nowMin: number }) {
  const d = view.content;
  const n = view.slot + 1;
  const p = dayProgress(d.stops, nowMin);
  const bookings = bookingsOn(trip, view.slot);
  const nextStop = p.next >= 0 ? d.stops[p.next] : null;
  const nowStop = p.current >= 0 ? d.stops[p.current] : null;
  const leg = p.current >= 0 && nextStop ? d.legs[p.current] : null;
  const leave = leg && nextStop ? legLeaveBy(leg.mode, leg.duration, nextStop.time, nowStop?.time) : null;

  return (
    <section aria-labelledby="td-h" class="today">
      <div class="dayhead">
        <div>
          <h2 id="td-h">Today · Day {n}{d.title ? `: ${d.title}` : ''}</h2>
          <div class="meta">
            {fmtDate(view.date, { weekday: 'long', day: 'numeric', month: 'long' })}
            {d.base && ` · ${d.base}`}
            {d.stay && ` · Stay: ${d.stay}`}
          </div>
        </div>
        <a class="btn" href={tripHref(trip.id, 'itinerary', String(n))}>Full day</a>
      </div>

      {!d.stops.length ? (
        <div class="placeholder">
          <p>Nothing planned for today.</p>
          <a class="primary btnlink" href={tripHref(trip.id, 'itinerary', String(n))}>Plan today</a>
        </div>
      ) : nextStop ? (
        <div class="nextup" aria-live="polite">
          {nowStop && <p class="td-now">Now: <b>{nowStop.name}</b></p>}
          <p class="td-label">{nowStop ? 'Next' : 'First stop'}</p>
          <h3>{nextStop.name}</h3>
          <p class="td-when">
            <TimeButton trip={trip} dayId={d.id} stop={nextStop} />
            {p.minutesUntil !== null && <span>{fmtUntil(p.minutesUntil)}</span>}
          </p>
          {leg && (leg.mode || leg.duration) && (
            <p class="td-leg">{[leg.mode, fmtDur(leg.duration)].filter(Boolean).join(' · ')}{leg.how[0] ? ` — ${leg.how[0]}` : ''}</p>
          )}
          {leave !== null && (
            <p class="td-leave">Leave by {fmtClock(leave)}{leave > nowMin ? ` · ${fmtUntil(leave - nowMin)}` : ' · now'}</p>
          )}
          {nextStop.notes && <p class="td-notes">{nextStop.notes}</p>}
          <div class="btnrow">
            <a class="primary btnlink" href={nowStop && leg?.travelMode ? dirUrl(stopTarget(nowStop), stopTarget(nextStop), leg.travelMode) : directionsHref(nextStop)} {...ext}>
              Directions
            </a>
            <a class="btn" href={stopUrl(nextStop)} {...ext}>Google Maps</a>
            <button
              type="button"
              class="btn"
              onClick={async () => {
                await saveDay(trip.id, d.id, (x) => setStopDone(x, nextStop.id, true));
                toast(`${nextStop.name} ticked off`, { label: 'Undo', run: () => void saveDay(trip.id, d.id, (x) => setStopDone(x, nextStop.id, false)) });
              }}
            >
              ✓ Done
            </button>
          </div>
          <Later stops={d.stops} from={p.next + 1} />
          <RunningLate trip={trip} dayId={d.id} stops={d.stops} from={p.next} />
        </div>
      ) : (
        <div class="nextup done">
          <p class="td-label">Today’s plan is done</p>
          <h3>{nowStop?.name ?? 'Enjoy the evening'}</h3>
          {d.stay && <p class="td-notes">Tonight: {d.stay}</p>}
        </div>
      )}
      {p.next < 0 && <DemoToday trip={trip} again />}

      {bookings.length > 0 && (
        <>
          <h3 class="sec">Today’s tickets and bookings</h3>
          <div class="td-bookings">
            {bookings.map((b) => (
              <TodayBooking key={b.id} trip={trip} b={b} dayId={trip.days[view.slot].id} />
            ))}
          </div>
        </>
      )}

      <div class="grid">
        <div>
          <WeatherBox trip={trip} day={d} date={view.date} />
          <DayMap trip={trip} view={view} />
        </div>
        <div class="side">
          {d.liveLinks.length > 0 && (
            <Fold name="td-check" title="Check on the day">
              <div class="links">{d.liveLinks.map((l, i) => <a key={i} href={l.url} {...ext}>{l.label}</a>)}</div>
            </Fold>
          )}
          {d.tips.length > 0 && (
            <Fold name="td-tips" title="Good to know" extra={d.tips.length}>
              <ul>{d.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </Fold>
          )}
          <NearbyPlaces trip={trip} view={view} />
          <NearbyShopping trip={trip} view={view} />
          <div class="box">
            <h3>Spent something?</h3>
            <a class="primary btnlink" href={tripHref(trip.id, 'expenses', 'new')}>Add expense</a>
          </div>
          <Converter trip={trip} />
        </div>
      </div>

      {tomorrow && <Tomorrow trip={trip} view={tomorrow} />}
    </section>
  );
}

const directionsHref = (s: Stop) =>
  s.geo ? directionsTo(s.geo.lat, s.geo.lng) : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(stopTarget(s))}`;

function Later({ stops, from }: { stops: Stop[]; from: number }) {
  const rest = stops.slice(from);
  if (!rest.length) return null;
  return (
    <details class="td-later">
      <summary>Later today ({rest.length})</summary>
      <ol>
        {rest.map((s) => (
          <li key={s.id}>{s.time && <time>{s.time}</time>} {s.name}</li>
        ))}
      </ol>
    </details>
  );
}

function Tomorrow({ trip, view }: { trip: Trip; view: DayView }) {
  const d = view.content;
  const first = d.stops[0];
  const bs = bookingsOn(trip, view.slot);
  return (
    <div class="box td-tomorrow">
      <h3>Tomorrow · Day {view.slot + 1}{d.title ? `: ${d.title}` : ''}</h3>
      <p>
        {fmtDate(view.date, { weekday: 'long', day: 'numeric', month: 'long' })}
        {d.base && ` · ${d.base}`}
      </p>
      {first && <p>First: <b>{first.name}</b>{first.time && ` at ${first.time}`}</p>}
      <TomorrowWeather trip={trip} day={d} date={view.date} />
      {d.international && <p class="intl">{d.international}</p>}
      {bs.length > 0 && <p>Bookings: {bs.map((b) => b.title).join(', ')}</p>}
      <a class="btn" href={tripHref(trip.id, 'itinerary', String(view.slot + 1))}>See tomorrow</a>
    </div>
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

function BeforeTrip({ trip, daysToGo }: { trip: Trip; daysToGo: number }) {
  const first = trip.days[0];
  return (
    <section aria-labelledby="td-h" class="today">
      <div class="nextup">
        <p class="td-label">Your trip starts</p>
        <h3 id="td-h">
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
      <p class="hint">During the trip this screen shows where you’re going next, today’s tickets and a map.</p>
      <PackingLine trip={trip} />
      <DemoToday trip={trip} />
      <Checklist trip={trip} fold="todo" />
    </section>
  );
}

function AfterTrip({ trip }: { trip: Trip }) {
  return (
    <section aria-labelledby="td-h" class="today">
      <div class="nextup done">
        <p class="td-label">Welcome home</p>
        <h3 id="td-h">{trip.name} is complete</h3>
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
