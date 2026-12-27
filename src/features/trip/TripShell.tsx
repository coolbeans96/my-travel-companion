import { useEffect } from 'preact/hooks';
import { useLive } from '../../db/live';
import { getTrip } from '../../db/trips';
import { setMeta } from '../../db/db';
import { TABS, tripHref } from '../../router';
import { fmtDateRange } from '../../model/util';
import { countdown } from '../trips/TripList';
import { TripSettings } from '../trips/TripSettings';
import { Itinerary } from '../itinerary/Itinerary';
import { Bookings } from '../bookings/Bookings';
import { Expenses } from '../expenses/Expenses';
import { Places } from '../places/Places';
import { Shopping } from '../shopping/Shopping';
import { Packing } from '../packing/Packing';
import { Phrases } from '../phrases/Phrases';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { BackupReminder } from './BackupReminder';
import { ShareBar } from '../share/ShareBar';
import { Today } from '../today/Today';
import { BottomBar } from './BottomBar';
import { tripPhase } from '../../logic/today';

export function TripShell({ tripId, tab: asked, sub }: { tripId: string; tab: string; sub: string }) {
  // null = not found, undefined = loading
  const trip = useLive(async () => (await getTrip(tripId)) ?? null, [tripId]);

  useEffect(() => {
    if (trip) setMeta('lastTrip', trip.id);
  }, [trip?.id]);

  useEffect(() => {
    if (trip) document.title = `${trip.name} · My Travel Companion`;
    return () => { document.title = 'My Travel Companion'; };
  }, [trip?.name]);

  if (trip === undefined) return <main class="wrap"><p class="empty">Loading…</p></main>;
  if (trip === null) {
    return (
      <main class="wrap" id="main">
        <h1>Trip not found</h1>
        <p>It may have been deleted on this device.</p>
        <a class="btn" href="#/">Back to your trips</a>
      </main>
    );
  }

  // Opening a trip without a section: Today while travelling, else the plan.
  const phase = tripPhase(trip);
  const tab = asked || (phase.kind === 'during' ? 'today' : 'itinerary');
  const label = countdown(trip);
  const pill = label.match(/^\d+/) ? <><b>{label.split(' ')[0]}</b>{label.slice(label.indexOf(' '))}</> : label;
  return (
    <>
      <header class="tripbar">
        <div class="wrap bar">
          <a href="#/" aria-label="Back to trips">←</a>
          <div class="name">
            <h1>{trip.name}</h1>
            <p>{fmtDateRange(trip.startDate, trip.endDate)}</p>
          </div>
          {/* "Day 2 today" opens the Today tab. */}
          {phase.kind === 'during' ? <a class="pill" href={tripHref(trip.id, 'today')}>{pill}</a> : <span class="pill">{pill}</span>}
        </div>
        <nav class="tabs" aria-label="Trip sections">
          <div class="wrap">
            {TABS.map(([id, name]) => (
              <a key={id} href={tripHref(trip.id, id)} aria-current={tab === id ? 'page' : undefined}>
                {id === 'settings' ? 'Settings' : name}
              </a>
            ))}
          </div>
        </nav>
      </header>
      <main class="wrap" id="main">
        {tab !== 'settings' && <ShareBar tripId={trip.id} />}
        <BackupReminder trip={trip} />
        <ErrorBoundary key={['bookings', 'expenses', 'places', 'shopping', 'phrases'].includes(tab) ? tab : tab + '/' + sub} label={TABS.find(([t]) => t === tab)?.[1]}>
        {tab === 'today' ? (
          <Today trip={trip} />
        ) : tab === 'settings' ? (
          <TripSettings trip={trip} />
        ) : tab === 'itinerary' ? (
          <Itinerary trip={trip} sub={sub} />
        ) : tab === 'bookings' ? (
          <Bookings trip={trip} sub={sub} />
        ) : tab === 'expenses' ? (
          <Expenses trip={trip} sub={sub} />
        ) : tab === 'places' ? (
          <Places trip={trip} sub={sub} />
        ) : tab === 'shopping' ? (
          <Shopping trip={trip} sub={sub} />
        ) : tab === 'packing' ? (
          <Packing trip={trip} />
        ) : (
          <Phrases trip={trip} sub={sub} />
        )}
        </ErrorBoundary>
      </main>
      <BottomBar tripId={trip.id} tab={tab} />
    </>
  );
}
