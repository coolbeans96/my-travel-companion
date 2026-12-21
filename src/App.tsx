import { useEffect } from 'preact/hooks';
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

  // Move focus to the page on navigation, for keyboard and screen-reader users.
  useEffect(() => {
    const main = document.getElementById('main');
    main?.setAttribute('tabindex', '-1');
    main?.focus({ preventScroll: true });
    scrollTo({ top: 0 });
  }, [route.name, route.name === 'trip' ? route.tripId : '']);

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
