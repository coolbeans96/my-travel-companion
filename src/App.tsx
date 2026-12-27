import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { useRoute } from './router';
import { TripList } from './features/trips/TripList';
import { NewTrip } from './features/trips/NewTrip';
import { TripShell } from './features/trip/TripShell';
import { DialogHost } from './ui/dialogs';
import { ViewerHost } from './ui/Viewer';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { PwaBanners } from './ui/PwaBanners';
import { JoinPage } from './features/share/JoinPage';

export function App() {
  const route = useRoute();
  const tripId = route.name === 'trip' ? route.tripId : '';
  const section = [route.name, tripId, route.name === 'trip' ? route.tab : ''].join('/');
  const lastSection = useRef('');

  // Move focus to the page on navigation, for keyboard and screen-reader users.
  useEffect(() => {
    const main = document.getElementById('main');
    main?.setAttribute('tabindex', '-1');
    main?.focus({ preventScroll: true });
  }, [route.name, tripId]);

  // Each section opens at its top. A page already visited is marked, so Back returns to where you were.
  // A layout effect, so a page that scrolls to something itself (one booking) does so afterwards.
  useLayoutEffect(() => {
    const visited = history.state?.seen;
    if (!visited) history.replaceState({ ...history.state, seen: true }, '');
    if (!visited && section !== lastSection.current) scrollTo({ top: 0 });
    lastSection.current = section;
  }, [route]);

  return (
    <>
      <a class="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        Skip to content
      </a>
      <ErrorBoundary key={route.name}>
        {route.name === 'home' && <TripList />}
        {route.name === 'new' && <NewTrip />}
        {route.name === 'join' && <JoinPage shareId={route.shareId} code={route.code} />}
        {route.name === 'trip' && <TripShell tripId={route.tripId} tab={route.tab} sub={route.sub} />}
      </ErrorBoundary>
      <PwaBanners />
      <DialogHost />
      <ViewerHost />
    </>
  );
}
