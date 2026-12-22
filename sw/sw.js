/* My Travel Companion service worker.
 * The build fills in VERSION and PRECACHE (see vite.config.ts).
 * - The app itself (every built file) is saved on install, so it opens offline.
 * - Map tiles you have looked at are kept (up to MAX_TILES) for offline maps.
 * - Weather and place lookups always go to the network; the app handles offline.
 * - A new version waits until the app asks it to take over ("Update" button).
 */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const APP_CACHE = 'app-' + VERSION;
const TILE_CACHE = 'tiles-v2';
const MAX_TILES = 3000;
// CARTO map tiles, served from a.–d.basemaps.cartocdn.com.
const TILE_HOST = '.basemaps.cartocdn.com';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('app-') && key !== APP_CACHE) await caches.delete(key);
        if (key.startsWith('tiles-') && key !== TILE_CACHE) await caches.delete(key); // old map style
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname.endsWith(TILE_HOST)) {
    event.respondWith(tile(event, req));
    return;
  }
  if (url.origin !== self.location.origin) return;

  // ignoreVary: servers mark files "Vary: Origin" and module scripts are sent
  // with an Origin header, which would otherwise never match the saved copy.
  const opts = { cacheName: APP_CACHE, ignoreVary: true, ignoreSearch: req.mode === 'navigate' };
  if (req.mode === 'navigate') {
    // The app is one page: always answer with the saved copy, so it opens offline.
    event.respondWith(caches.match('index.html', opts).then((r) => r || fetch(req)));
    return;
  }
  event.respondWith(caches.match(req, opts).then((r) => r || fetch(req)));
});

let puts = 0;
async function tile(event, req) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) {
      event.waitUntil(
        cache.put(req, res.clone()).then(() => (++puts % 100 === 0 ? trimTiles(cache) : undefined)),
      );
    }
    return res;
  } catch {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function trimTiles(cache) {
  const keys = await cache.keys();
  // Oldest first: drop the earliest-saved tiles over the limit.
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
}
