import { useEffect, useState } from 'preact/hooks';

/**
 * Hash routes, so the app works on GitHub Pages (no server rewrites) and
 * offline from the home screen.
 *   #/                      trip list
 *   #/new                   new trip
 *   #/join/<share>/<code>   join a shared trip (invite link)
 *   #/trip/<id>/<tab>       a trip; tab defaults to itinerary
 */
export type Route =
  | { name: 'home' }
  | { name: 'new' }
  | { name: 'join'; shareId: string; code: string }
  | { name: 'trip'; tripId: string; tab: string; sub: string };

export const TABS = [
  ['today', 'Today'],
  ['itinerary', 'Itinerary'],
  ['places', 'Places'],
  ['shopping', 'Shopping'],
  ['packing', 'Packing'],
  ['bookings', 'Bookings'],
  ['expenses', 'Expenses'],
  ['phrases', 'Phrases'],
  ['settings', 'Trip settings'],
] as const;

export const TAB_ICON: Record<string, string> = {
  today: '☀️', itinerary: '🗓️', places: '📍', shopping: '🛍️', packing: '🧳',
  bookings: '🎫', expenses: '💰', phrases: '💬', settings: '⚙️',
};

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  if (parts[0] === 'new') return { name: 'new' };
  if (parts[0] === 'join') return { name: 'join', shareId: parts[1] ?? '', code: parts[2] ?? '' };
  if (parts[0] === 'trip' && parts[1]) {
    // No tab: the trip picks (Today during the trip, else the itinerary).
    const tab = TABS.some(([t]) => t === parts[2]) ? parts[2] : '';
    return { name: 'trip', tripId: parts[1], tab, sub: parts[3] ?? '' };
  }
  return { name: 'home' };
}

export const tripHref = (id: string, tab = '', sub = '') =>
  `#/trip/${encodeURIComponent(id)}${tab ? '/' + tab : ''}${sub ? '/' + encodeURIComponent(sub) : ''}`;

export function go(href: string) {
  location.hash = href.replace(/^#/, '');
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}
