import { render } from 'preact';
import { App } from './App';
import { db, getMeta, setMeta } from './db/db';
import { addDemoTrip } from './features/trips/actions';
import { startPwa } from './ui/pwa';
import { startSync } from './sync/state';
import './styles/share.css';
import './styles/app.css';
import './styles/itinerary.css';
import './styles/bookings.css';
import './styles/expenses.css';
import './styles/maps.css';
import './styles/places.css';
import './styles/today.css';
import './styles/lists.css';
import './styles/packing.css';
import './styles/phrases.css';

async function firstRun() {
  // Add the demo trip once, the first time the app opens on a device.
  if (await getMeta('seeded')) return;
  if ((await db.trips.count()) === 0) await addDemoTrip();
  await setMeta('seeded', true);
}

firstRun().catch((e) => console.error(e));
startSync().catch((e) => console.error(e));
startPwa();
render(<App />, document.getElementById('app')!);
