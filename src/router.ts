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

/** Asked before leaving the current page; false keeps it open. */
type LeaveGuard = () => boolean | Promise<boolean>;
let guard: LeaveGuard | null = null;

/** A form with something to lose sets this while it is open. Returns how to take it off again. */
export function guardLeaving(g: LeaveGuard): () => void {
  guard = g;
  return () => { if (guard === g) guard = null; };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    // The page on screen: while its guard asks, the address may already have moved on.
    let shown = location.hash;
    let asking = false;
    const show = () => {
      shown = location.hash;
      setRoute(parseHash(shown));
    };
    const on = async () => {
      if (asking) return;
      if (!guard || location.hash === shown) return show();
      let ok = guard();
      if (typeof ok !== 'boolean') {
        asking = true;
        try {
          ok = await ok;
        } finally {
          asking = false;
        }
      }
      if (ok) return show();
      if (location.hash === shown) return;
      // Stay: undo the step. A page not seen before was a tapped link; otherwise it was Back.
      if (history.state?.seen) go(shown);
      else history.back();
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}
