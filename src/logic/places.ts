import type { Area, GeoPin, Place, PlaceCategory, Trip } from '../model/schema';
import { newId, safeUrl } from '../model/util';

/*
 * Reading Google Maps exports and fitting the places into the trip.
 * Plain string parsing (no DOM) so it runs the same in tests and on phones.
 */

export interface RawPlace {
  name: string;
  list: string;
  lat: number | null;
  lng: number | null;
  address: string;
  note: string;
  url: string;
  tags: string;
}

export class PlacesFileError extends Error {}

// ---------- coordinates ----------

const okLatLng = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

/**
 * Coordinates from a full Google Maps link, or a pasted "lat, lng".
 * Short maps.app.goo.gl links hold no coordinates and return null.
 */
export function coordsFromText(text: string): { lat: number; lng: number } | null {
  let s = (text || '').replace(/\+/g, ' ');
  try {
    s = decodeURIComponent(s);
  } catch {
    // Leave badly encoded links as they are.
  }
  s = s.trim();
  const pats = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, // the place itself (more exact than the view centre)
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|center|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /\/(?:search|place|dir)\/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/,
  ];
  for (const re of pats) {
    const m = re.exec(s);
    if (m && okLatLng(+m[1], +m[2])) return { lat: +m[1], lng: +m[2] };
  }
  return null;
}

export interface MapText {
  /** The link in the text, if any. */
  url: string;
  /** A place name: from the link (/maps/place/Name/ or ?q=Name), or the first line shared with it. */
  name: string;
  /** The other lines shared with the link, usually the street address. */
  address: string;
  coords: { lat: number; lng: number } | null;
  /** A maps.app.goo.gl or goo.gl link: it opens Google Maps but holds no location. */
  short: boolean;
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s.replace(/\+/g, ' ');
  }
};

/**
 * Read what was pasted from Google Maps: a full link, a short share link,
 * the phone's share text ("Name\nhttps://maps.app.goo.gl/…"), or plain words.
 */
export function readMapText(text: string): MapText {
  const t = (text || '').trim();
  const url = t.match(/https?:\/\/\S+/i)?.[0] ?? '';
  const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s"'“”,:–-]+|[\s"'“”,:–-]+$/g, '');
  // Phones share "Name\nAddress\nlink"; without a link, the text is a search.
  const lines = url ? t.replace(url, '\n').split(/\n/).map(tidy).filter(Boolean) : [tidy(t)];
  let fromUrl = '';
  if (url) {
    const place = url.match(/\/maps\/place\/([^/@?#]+)/i)?.[1];
    const q = url.match(/[?&](?:q|query)=([^&#]+)/i)?.[1];
    const pick = place ?? q ?? '';
    if (pick && !coordsFromText(decode(pick))) fromUrl = decode(pick).trim();
  }
  const name = fromUrl || lines[0] || '';
  return {
    url,
    name: name.slice(0, 160),
    address: (url ? lines.filter((l) => l !== name).join(', ') : '').slice(0, 200),
    coords: coordsFromText(url || t),
    short: /(^|\.)goo\.gl\//i.test(url.replace(/^https?:\/\//i, '')),
  };
}

/** Rough middle of the trip's located areas, to steer map lookups. */
export function tripCentre(trip: Trip): { lat: number; lng: number } | undefined {
  const pts = trip.areas.filter((a) => a.lat !== undefined && a.lng !== undefined);
  if (!pts.length) return undefined;
  return { lat: pts.reduce((s, a) => s + a.lat!, 0) / pts.length, lng: pts.reduce((s, a) => s + a.lng!, 0) / pts.length };
}

/** Distance in km between two points. */
export function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const r = Math.PI / 180;
  const dLat = (bLat - aLat) * r;
  const dLng = (bLng - aLng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- file formats ----------

/** RFC 4180 CSV, with quotes, doubled quotes and line breaks in fields. */
export function parseCsv(t: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let f = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') { f += '"'; i++; } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

/** Google Takeout "Saved" list (Title, Note, URL, Tags, Comment) or any CSV with name and lat/lng columns. */
export function fromCsv(text: string, list: string): RawPlace[] {
  const rows = parseCsv(text.replace(/^\ufeff/, ''));
  const hi = rows.findIndex((r) => r.some((c) => /^(title|name)$/i.test(c.trim())));
  if (hi < 0) return [];
  const h = rows[hi].map((c) => c.trim().toLowerCase());
  const ix = (...keys: string[]) => h.findIndex((c) => keys.includes(c));
  const iN = ix('title', 'name'), iU = ix('url', 'google maps url', 'link'), iNote = ix('note', 'description');
  const iCom = ix('comment'), iLat = ix('latitude', 'lat'), iLng = ix('longitude', 'lng', 'lon', 'long'), iA = ix('address'), iT = ix('tags');
  return rows
    .slice(hi + 1)
    .filter((r) => r[iN]?.trim())
    .map((r) => {
      const url = iU >= 0 ? (r[iU] ?? '').trim() : '';
      let lat = iLat >= 0 ? parseFloat(r[iLat]) : NaN;
      let lng = iLng >= 0 ? parseFloat(r[iLng]) : NaN;
      if (!okLatLng(lat, lng)) ({ lat, lng } = coordsFromText(url) ?? { lat: NaN, lng: NaN });
      const note = [iNote >= 0 ? r[iNote] : '', iCom >= 0 ? r[iCom] : ''].map((x) => (x ?? '').trim()).filter(Boolean).join(' · ');
      return {
        name: r[iN].trim(),
        list,
        lat: okLatLng(lat, lng) ? lat : null,
        lng: okLatLng(lat, lng) ? lng : null,
        address: iA >= 0 ? (r[iA] ?? '').trim() : '',
        note,
        url,
        tags: iT >= 0 ? (r[iT] ?? '').trim() : '',
      };
    });
}

const decodeXml = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
const stripHtml = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i').exec(xml);
  return m ? decodeXml(m[1]).trim() : '';
};

/** KML from Google My Maps (folders become lists). */
export function fromKml(xml: string, fallback: string): RawPlace[] {
  if (!/<kml[\s>]/i.test(xml) && !/<Placemark[\s>]/i.test(xml)) throw new PlacesFileError('That file isn’t KML.');
  const out: RawPlace[] = [];
  // Walk folders and placemarks in document order, tracking the folder we're in.
  const tokens = /<Folder\b[^>]*>|<\/Folder>|<Placemark\b[^>]*>[\s\S]*?<\/Placemark>/gi;
  const folders: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = tokens.exec(xml))) {
    const t = m[0];
    if (/^<Folder/i.test(t)) {
      // The folder's own <name> comes before its first child element.
      const rest = xml.slice(tokens.lastIndex, tokens.lastIndex + 2000);
      const nm = /^\s*<name>([\s\S]*?)<\/name>/i.exec(rest);
      folders.push(nm ? decodeXml(nm[1]).trim() : '');
    } else if (/^<\/Folder/i.test(t)) folders.pop();
    else {
      const name = tag(t.replace(/<ExtendedData[\s\S]*?<\/ExtendedData>/i, ''), 'name');
      if (!name) continue;
      const point = /<Point\b[\s\S]*?<coordinates>\s*([^<]+?)\s*<\/coordinates>/i.exec(t);
      const [lng, lat] = point ? point[1].split(/[,\s]+/).map(Number) : [NaN, NaN];
      out.push({
        name,
        list: folders.filter(Boolean).at(-1) || fallback,
        lat: okLatLng(lat, lng) ? lat : null,
        lng: okLatLng(lat, lng) ? lng : null,
        address: tag(t, 'address'),
        note: stripHtml(tag(t, 'description')).slice(0, 300),
        url: '',
        tags: '',
      });
    }
  }
  return out;
}

/** GeoJSON, including Google Takeout "Saved Places.json". */
export function fromGeoJson(text: string, fallback: string): RawPlace[] {
  let j: unknown;
  try {
    j = JSON.parse(text.replace(/^\ufeff/, ''));
  } catch {
    throw new PlacesFileError('That file isn’t valid JSON.');
  }
  const o = j as { features?: unknown[] };
  const feats = Array.isArray(o?.features) ? o.features : Array.isArray(j) ? j : [];
  const out: RawPlace[] = [];
  for (const f of feats as Record<string, unknown>[]) {
    if (!f || typeof f !== 'object') continue;
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const loc = (p.location ?? {}) as Record<string, unknown>;
    const g = ((f.geometry ?? {}) as { coordinates?: unknown }).coordinates;
    let lng = Array.isArray(g) ? Number(g[0]) : NaN;
    let lat = Array.isArray(g) ? Number(g[1]) : NaN;
    const url = String(p.google_maps_url ?? p['Google Maps URL'] ?? p.url ?? '');
    if (!okLatLng(lat, lng)) ({ lat, lng } = coordsFromText(url) ?? { lat: NaN, lng: NaN });
    const name = String(loc.name ?? p.Title ?? p.name ?? p.title ?? loc.address ?? '').trim();
    if (!name) continue;
    out.push({
      name,
      list: String(p.list ?? fallback),
      lat: okLatLng(lat, lng) ? lat : null,
      lng: okLatLng(lat, lng) ? lng : null,
      address: String(loc.address ?? p.address ?? '').trim(),
      note: String(p.Comment ?? p.comment ?? p.note ?? p.description ?? '').trim(),
      url,
      tags: '',
    });
  }
  return out;
}

/** List name from a file name: "Japan food.csv" → "Japan food". */
export function listNameFromFile(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/^[0-9a-f]{8}-/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported';
}

/** Pick the parser from the file's name and content. KMZ must be unzipped first. */
export function parsePlacesText(fileName: string, text: string): RawPlace[] {
  const list = listNameFromFile(fileName);
  const head = text.slice(0, 400).replace(/^\ufeff/, '').trimStart();
  if (/\.kml$/i.test(fileName) || head.startsWith('<')) return fromKml(text, list);
  if (/\.(geo)?json$/i.test(fileName) || head.startsWith('{') || head.startsWith('[')) return fromGeoJson(text, list);
  const rows = fromCsv(text, list);
  if (!rows.length && !/title|name/i.test(text.slice(0, 500))) {
    throw new PlacesFileError('Couldn’t find places in that file. Use a CSV, KML, KMZ or GeoJSON export from Google Maps.');
  }
  return rows;
}

// ---------- fitting places into the trip ----------

const FOOD = /restaurant|food|eat|ramen|sushi|udon|soba|izakaya|yakitori|curry|cafe|café|coffee|kaffee|bakery|patisserie|pastelaria|tasca|bistro|brasserie|pizza|burger|bar\b|pub\b|beer|wine|tea\b|dessert|ice cream|gelato|noodle|dumpling|bbq|grill|diner|kitchen|食堂|ラーメン|寿司|カフェ|居酒屋|レストラン|喫茶/i;
const SHOP = /shop|store|market|mall|outlet|boutique|souvenir|department|don quijote|uniqlo|daiso|loft|tokyu hands|muji|pharmacy|drugstore|supermarket|bookstore|ショップ|店|市場|ドラッグ/i;
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Saved places matching what's typed, accents or not ("jeronimos"): names that start with it first, then the given order. */
export function matchPlaces<T extends { name: string }>(places: T[], text: string, max = 5): T[] {
  const q = plain(text);
  if (q.length < 2) return [];
  const at = places.map((p) => ({ p, i: plain(p.name).indexOf(q) })).filter((x) => x.i >= 0);
  return [...at.filter((x) => x.i === 0), ...at.filter((x) => x.i > 0)].slice(0, max).map((x) => x.p);
}

/** The pin a stop gets from a saved place, or null when the place has none. */
export const placePin = (p: Place): GeoPin | null =>
  p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng, query: p.url || p.name, manual: true } : null;

const STAY = /hotel|hostel|inn\b|ryokan|resort|lodge|guest ?house|apartment|airbnb|airport|station|terminal|bus stop|ホテル|旅館|空港|駅/i;

function catFromTags(tags: string): PlaceCategory | '' {
  const f = tags.split(/[;,]/)[0].toLowerCase().trim();
  if (!f) return '';
  if (/food|dessert|drink|late night|cafe|eat/.test(f)) return 'food';
  if (/shop/.test(f)) return 'shop';
  if (/hotel|transport|stay/.test(f)) return 'stay';
  return 'sight';
}

export function guessCategory(r: Pick<RawPlace, 'name' | 'list' | 'tags' | 'note'>): PlaceCategory {
  const fromTags = catFromTags(r.tags);
  if (fromTags) return fromTags;
  if (STAY.test(r.name)) return 'stay';
  if (/restaurant|food|eat|ramen|cafe|café|dining|drink|bar|want to eat/i.test(r.list)) return 'food';
  if (/shop|store|buy|souvenir|shopping/i.test(r.list)) return 'shop';
  if (/sight|see|attraction|visit|things to do|museum|onsen|want to go/i.test(r.list)) return 'sight';
  if (FOOD.test(r.name)) return 'food';
  if (SHOP.test(r.name)) return 'shop';
  return 'sight';
}

const DEFAULT_RADIUS_KM = 3;

/**
 * Which trip area a place belongs to. By coordinates when it has them
 * (closest area whose radius covers it), else by area name or keywords
 * found in its name or address.
 */
export function matchArea(areas: Area[], r: Pick<RawPlace, 'name' | 'address' | 'lat' | 'lng'>): { areaId: string; guessed: boolean } {
  if (r.lat !== null && r.lng !== null) {
    // The most specific area wins: "Lisbon: Baixa" before the whole of "Lisbon".
    let best = '';
    let bestRad = Infinity;
    let bestD = Infinity;
    for (const a of areas) {
      if (a.lat === undefined || a.lng === undefined) continue;
      const rad = a.radiusKm || DEFAULT_RADIUS_KM;
      const d = km(r.lat, r.lng, a.lat, a.lng);
      if (d > rad) continue;
      if (rad < bestRad || (rad === bestRad && d < bestD)) {
        best = a.id;
        bestRad = rad;
        bestD = d;
      }
    }
    if (best) return { areaId: best, guessed: false };
  }
  const text = `${r.name} ${r.address}`.toLowerCase();
  for (const a of areas) {
    const words = [a.name.split(':')[0], ...a.keywords].map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 3);
    if (words.some((w) => text.includes(w))) return { areaId: a.id, guessed: true };
  }
  return { areaId: '', guessed: false };
}

const placeKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

export interface ImportResult {
  places: Place[];
  skipped: number;
  matched: number;
  noCoords: number;
}

/** The list name of places made by the Shopping tab. They go when no item uses them. */
export const SHOP_LIST = 'Shopping list';

/** Turn parsed rows into trip places, skipping ones already in the trip. */
export function toPlaces(trip: Trip, rows: RawPlace[], forced: PlaceCategory | '' = ''): ImportResult {
  const have = new Set(trip.places.map((p) => placeKey(p.name)));
  const places: Place[] = [];
  let skipped = 0;
  for (const r of rows) {
    const k = placeKey(r.name);
    if (have.has(k)) { skipped++; continue; }
    have.add(k);
    const { areaId, guessed } = matchArea(trip.areas, r);
    places.push({
      id: newId('p'),
      name: r.name.slice(0, 120),
      category: forced || guessCategory(r),
      areaId,
      url: safeUrl(r.url),
      lat: r.lat,
      lng: r.lng,
      note: r.note.slice(0, 300),
      // Never taken for the mark of the Others type (see placeKinds.ts).
      tags: r.tags.split(/[;]/).map((x) => x.trim()).filter((x) => x && x !== 'type:other').join('; '),
      list: r.list.trim() === SHOP_LIST ? `${SHOP_LIST} (imported)` : r.list.slice(0, 80),
      visited: false,
      areaGuessed: guessed,
    });
  }
  return {
    places,
    skipped,
    matched: places.filter((p) => p.areaId).length,
    noCoords: places.filter((p) => p.lat === null).length,
  };
}

/** Re-run area matching for every place (after areas change). Hand-picked areas are kept. */
export function rematchAreas(trip: Trip, keepManual: Set<string> = new Set()): number {
  let changed = 0;
  for (const p of trip.places) {
    if (keepManual.has(p.id)) continue;
    const m = matchArea(trip.areas, { name: p.name, address: '', lat: p.lat, lng: p.lng });
    if (m.areaId && m.areaId !== p.areaId) {
      p.areaId = m.areaId;
      p.areaGuessed = m.guessed;
      changed++;
    }
  }
  return changed;
}

/**
 * Rename an area. Renaming it to the name of another area merges the two:
 * days, places and shopping move to the other one, and its circle grows to
 * cover both.
 */
export function renameArea(trip: Trip, id: string, name: string): 'renamed' | 'merged' | 'none' {
  const a = trip.areas.find((x) => x.id === id);
  name = name.trim().slice(0, 80);
  if (!a || !name) return 'none';
  const into = trip.areas.find((x) => x.id !== id && x.name.trim().toLowerCase() === name.toLowerCase());
  if (!into) {
    a.name = name;
    return 'renamed';
  }
  const swap = (ids: string[]) => [...new Set(ids.map((x) => (x === id ? into.id : x)))];
  for (const d of trip.days) d.areaIds = swap(d.areaIds);
  for (const p of trip.places) if (p.areaId === id) p.areaId = into.id;
  for (const it of trip.shopping.items) it.areaIds = swap(it.areaIds);
  for (const r of trip.shopping.rules) r.areaIds = swap(r.areaIds);
  for (const i of trip.shopping.ideas) i.areaIds = swap(i.areaIds);
  into.keywords = [...new Set([...into.keywords, ...a.keywords, a.name.toLowerCase()])];
  into.shopHint ||= a.shopHint;
  if (a.lat !== undefined && a.lng !== undefined) {
    if (into.lat === undefined || into.lng === undefined) {
      into.lat = a.lat;
      into.lng = a.lng;
      into.radiusKm = a.radiusKm;
    } else {
      const reach = km(into.lat, into.lng, a.lat, a.lng) + (a.radiusKm || DEFAULT_RADIUS_KM);
      into.radiusKm = Math.min(40, Math.max(into.radiusKm || DEFAULT_RADIUS_KM, Math.ceil(reach * 10) / 10));
    }
  }
  trip.areas = trip.areas.filter((x) => x.id !== id);
  return 'merged';
}

/** Trip days (1-based) whose areas include this area. */
export function daysForArea(trip: Trip, areaId: string): number[] {
  if (!areaId) return [];
  return trip.days.map((d, i) => (d.areaIds.includes(areaId) ? i + 1 : 0)).filter(Boolean);
}
