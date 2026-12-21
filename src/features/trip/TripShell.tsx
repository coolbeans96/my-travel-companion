import { useEffect, useRef, useState } from 'preact/hooks';
import { coverStyle, useCoverUrl } from '../../ui/Cover';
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

  const coverUrl = useCoverUrl(trip ?? { cover: '' });

  // Once the big header scrolls away, show a one-line title above the tabs.
  const headerRef = useRef<HTMLElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [!!trip]);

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
  const tab = asked || (tripPhase(trip).kind === 'during' ? 'today' : 'itinerary');
  const label = countdown(trip);
  const pill = label.match(/^\d+/) ? <><b>{label.split(' ')[0]}</b>{label.slice(label.indexOf(' '))}</> : label;
  return (
    <>
      <header class={coverUrl ? 'top has-cover' : 'top'} ref={headerRef} style={coverStyle(coverUrl, trip.coverPosition)}>
        <div class="wrap">
          <div>
            <a class="back" href="#/">← Trips</a>
            <h1>{trip.name}</h1>
            <p>{trip.subtitle ? `${trip.subtitle} — ` : ''}{fmtDateRange(trip.startDate, trip.endDate)}</p>
          </div>
          <span class="pill">{pill}</span>
        </div>
      </header>
      <nav class={stuck ? 'tabs stuck' : 'tabs'} aria-label="Trip sections">
        <div class="mini" aria-hidden={!stuck}>
          <div class="wrap">
            <a href="#/" tabIndex={stuck ? 0 : -1} aria-label="Back to trips">←</a>
            <b>{trip.name}</b>
            <span class="pill">{pill}</span>
          </div>
        </div>
        <div class="wrap tabrow">
          {TABS.map(([id, name]) => (
            <a key={id} href={tripHref(trip.id, id)} aria-current={tab === id ? 'page' : undefined}>
              {id === 'settings' ? 'Settings' : name}
            </a>
          ))}
        </div>
      </nav>
      <main class="wrap" id="main">
        {tab !== 'settings' && <ShareBar tripId={trip.id} />}
        <BackupReminder trip={trip} />
        <ErrorBoundary key={tab + '/' + sub} label={TABS.find(([t]) => t === tab)?.[1]}>
        {tab === 'today' ? (
          <Today trip={trip} />
        ) : tab === 'settings' ? (
          <TripSettings trip={trip} />
        ) : tab === 'itinerary' ? (
          <Itinerary trip={trip} sub={sub} />
        ) : tab === 'bookings' ? (
          <Bookings key={sub} trip={trip} sub={sub} />
        ) : tab === 'expenses' ? (
          <Expenses key={sub} trip={trip} sub={sub} />
        ) : tab === 'places' ? (
          <Places trip={trip} />
        ) : tab === 'shopping' ? (
          <Shopping trip={trip} />
        ) : tab === 'packing' ? (
          <Packing trip={trip} />
        ) : (
          <Phrases trip={trip} />
        )}
        </ErrorBoundary>
      </main>
      <BottomBar tripId={trip.id} tab={tab} />
    </>
  );
}
