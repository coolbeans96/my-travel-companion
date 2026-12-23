/*
 * Looking up places on OpenStreetMap's free Nominatim service.
 * Its rules: at most one request a second, and results should be stored
 * rather than looked up again. Only the search text is sent.
 */

export interface GeoHit {
  lat: number;
  lng: number;
  label: string;
}

let last = 0;
let chain: Promise<unknown> = Promise.resolve();
const cache = new Map<string, GeoHit | null>();

/** Bias results towards a point (e.g. the day's area) without excluding others. */
export interface Near {
  lat: number;
  lng: number;
}

async function request(q: string, near?: Near): Promise<GeoHit | null> {
  const wait = last + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const p = new URLSearchParams({ q, format: 'jsonv2', limit: '1', 'accept-language': 'en' });
  if (near) {
    const d = 0.5; // about 50 km each way
    p.set('viewbox', [near.lng - d, near.lat + d, near.lng + d, near.lat - d].join(','));
  }
  const res = await fetch('https://nominatim.openstreetmap.org/search?' + p.toString(), { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Lookup failed (' + res.status + ')');
  const j = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  if (!j.length) return null;
  return { lat: +j[0].lat, lng: +j[0].lon, label: j[0].display_name };
}

/**
 * Find a place by name. Queued so requests never go faster than one a second.
 * With `nearOnly`, nothing found near `near` means not found (no worldwide try).
 */
export function geocode(q: string, near?: Near, nearOnly = false): Promise<GeoHit | null> {
  const key = q.trim().toLowerCase() + (near ? `@${near.lat.toFixed(1)},${near.lng.toFixed(1)}${nearOnly ? '!' : ''}` : '');
  if (!q.trim()) return Promise.resolve(null);
  if (cache.has(key)) return Promise.resolve(cache.get(key)!);
  const job = chain.then(async () => {
    let hit = await request(q, near);
    // Nothing near the area? Try anywhere.
    if (!hit && near && !nearOnly) hit = await request(q);
    cache.set(key, hit);
    return hit;
  });
  chain = job.catch(() => undefined);
  return job;
}
