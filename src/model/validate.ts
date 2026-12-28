import {
  FILE_FORMAT,
  MAX_TRAVELLERS,
  SCHEMA_VERSION,
  type Area,
  type Booking,
  type ChecklistItem,
  type ConfirmStatus,
  type CurrencyRates,
  type Day,
  type ExchangeRate,
  type Expense,
  type ExpenseCategory,
  type GeoPin,
  DEFAULT_EXPENSE_CATEGORIES,
  type Leg,
  type LinkItem,
  type MapList,
  type PackingItem,
  type Phrasebook,
  type Place,
  type PlaceCategory,
  type ShoppingItem,
  type ShopRef,
  type Bag,
  type BagAllowance,
  type BagKind,
  type Stop,
  type ToConfirmItem,
  type TravelMode,
  type TransportKind,
  type Traveller,
  type Trip,
  type TripFile,
} from './schema';
import { tidyPacker } from './packer';
import { dateRange, isIsoDate, newId, safeUrl } from './util';

/** A problem with an imported file, worded for the person importing it. */
export class TripFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TripFileError';
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, def = ''): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : def);
const num = (v: unknown, def = 0): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : def;
};
const optNum = (v: unknown): number | undefined => {
  const n = num(v, NaN);
  return Number.isFinite(n) ? n : undefined;
};
const nullNum = (v: unknown): number | null => optNum(v) ?? null;
const bool = (v: unknown): boolean => v === true;
const arr = <T>(v: unknown, fn: (x: unknown, i: number) => T | null): T[] =>
  Array.isArray(v) ? v.map(fn).filter((x): x is T => x !== null) : [];
const strs = (v: unknown): string[] => arr(v, (x) => (typeof x === 'string' ? x : null));
const id = (v: unknown, prefix: string): string => {
  const s = str(v).trim();
  return s && s.length <= 80 ? s : newId(prefix);
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], def: T): T =>
  (allowed as readonly unknown[]).includes(v) ? (v as T) : def;
const rateOf = (v: unknown): ExchangeRate | null => {
  if (!isObj(v)) return null;
  const perBase = num(v.perBase);
  const base = str(v.base).trim().toUpperCase();
  return perBase > 0 && /^[A-Z]{3}$/.test(base) ? { base, perBase } : null;
};
export const validLatLng = (lat: unknown, lng: unknown): boolean =>
  typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) &&
  Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
const geoOf = (v: unknown): GeoPin | null => {
  if (!isObj(v)) return null;
  const lat = num(v.lat, NaN);
  const lng = num(v.lng, NaN);
  return validLatLng(lat, lng) ? { lat, lng, query: str(v.query), manual: bool(v.manual) } : null;
};
const chargedOf = (v: unknown): Expense['charged'] => {
  if (!isObj(v)) return null;
  const amount = num(v.amount);
  const base = str(v.base).trim().toUpperCase();
  return amount > 0 && /^[A-Z]{3}$/.test(base) ? { base, amount } : null;
};
const currency = (v: unknown, def: string): string => {
  const s = str(v).trim().toUpperCase();
  return /^[A-Z]{3}$/.test(s) ? s : def;
};

/** Make ids unique within a list, keeping the first occurrence. */
function dedupeIds<T extends { id: string }>(items: T[], prefix: string): T[] {
  const seen = new Set<string>();
  return items.map((it) => {
    if (seen.has(it.id)) it = { ...it, id: newId(prefix) };
    seen.add(it.id);
    return it;
  });
}

const link = (v: unknown): LinkItem | null => {
  if (Array.isArray(v)) v = { label: v[0], url: v[1] };
  if (!isObj(v)) return null;
  const url = safeUrl(v.url);
  return url ? { label: str(v.label) || url, url } : null;
};

const TRAVEL_MODES: readonly TravelMode[] = ['walking', 'transit', 'driving', 'bicycling', ''];
const TRANSPORT_KINDS: readonly (TransportKind | '')[] = ['walk', 'transit', 'taxi', 'drive', 'cycle', ''];
const CATEGORIES: readonly PlaceCategory[] = ['food', 'sight', 'shop', 'stay'];
const BAG_KINDS: readonly BagKind[] = ['checked', 'cabin', 'personal'];
const CONFIRM: readonly ConfirmStatus[] = ['ok', 'part', 'no'];

export function blankDay(date: string): Day {
  return {
    id: newId('d'),
    date,
    title: '',
    base: '',
    stay: '',
    areaIds: [],
    international: '',
    local: '',
    plan: '',
    stops: [],
    legs: [],
    tips: [],
    liveLinks: [],
    infoBoxes: [],
  };
}

export function emptyPhrasebook(): Phrasebook {
  return { language: '', languageName: '', groups: [], taxiCards: [], emergency: [], emergencyNotes: '' };
}

/** Migrate older schema versions forward. Version 1 is the first. */
function migrateTrip(raw: Obj): Obj {
  const v = num(raw.schemaVersion, 1);
  if (v > SCHEMA_VERSION) {
    throw new TripFileError(
      `This trip was saved by a newer version of the app (format ${v}). Reload the app to update it, then import again.`,
    );
  }
  return raw;
}

/**
 * Turn anything that looks like a trip into a valid Trip: missing optional
 * fields get defaults, unknown fields are dropped, bad links are removed.
 * Throws TripFileError when the essentials (name, dates, travellers) are wrong.
 */
export function normalizeTrip(input: unknown): Trip {
  if (!isObj(input)) throw new TripFileError('This file doesn’t contain a trip.');
  const raw = migrateTrip(input);

  const name = str(raw.name).trim();
  if (!name) throw new TripFileError('The trip has no name.');
  const startDate = str(raw.startDate);
  const endDate = str(raw.endDate);
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
    throw new TripFileError('The trip needs a start and end date (YYYY-MM-DD).');
  }
  if (endDate < startDate) throw new TripFileError('The trip ends before it starts.');
  const range = dateRange(startDate, endDate);
  if (range.length > 120) throw new TripFileError('Trips can be at most 120 days long.');

  const travellers = dedupeIds(
    arr<Traveller>(raw.travellers, (t) => {
      if (!isObj(t)) return null;
      const n = str(t.name).trim();
      if (!n) return null;
      return { id: id(t.id, 't'), name: n.slice(0, 40), short: (str(t.short).trim() || n).slice(0, 3) };
    }),
    't',
  );
  if (travellers.length < 1) throw new TripFileError('The trip needs at least one traveller.');
  if (travellers.length > MAX_TRAVELLERS) throw new TripFileError(`A trip can have at most ${MAX_TRAVELLERS} travellers.`);
  const tIds = new Set(travellers.map((t) => t.id));

  const baseCurrency = currency(raw.baseCurrency, 'BND');
  const currencies = [...new Set([baseCurrency, ...strs(raw.currencies).map((c) => currency(c, '')).filter(Boolean)])];

  const areas = dedupeIds(
    arr<Area>(raw.areas, (a) => {
      if (!isObj(a) || !str(a.name).trim()) return null;
      const out: Area = { id: id(a.id, 'a'), name: str(a.name).trim(), keywords: strs(a.keywords) };
      const lat = optNum(a.lat), lng = optNum(a.lng), r = optNum(a.radiusKm);
      if (lat !== undefined && lng !== undefined) {
        out.lat = lat;
        out.lng = lng;
        out.radiusKm = r && r > 0 ? r : 2;
      }
      if (str(a.shopHint)) out.shopHint = str(a.shopHint);
      return out;
    }),
    'a',
  );
  const areaIds = new Set(areas.map((a) => a.id));
  const keepAreas = (v: unknown) => strs(v).filter((a) => areaIds.has(a));

  // Days: exactly one per date in the range, matched by date.
  const byDate = new Map<string, Obj>();
  arr(raw.days, (d) => (isObj(d) && isIsoDate(d.date) ? d : null)).forEach((d) => {
    if (!byDate.has(d.date as string)) byDate.set(d.date as string, d);
  });
  const days: Day[] = dedupeIds(
    range.map((date) => {
      const d = byDate.get(date);
      if (!d) return blankDay(date);
      const stops = arr<Stop>(d.stops, (s) =>
        isObj(s) && str(s.name).trim()
          ? { id: id(s.id, 's'), time: str(s.time), name: str(s.name).trim(), mapQuery: str(s.mapQuery), notes: str(s.notes), geo: geoOf(s.geo), ...(s.done === true ? { done: true } : {}) }
          : null,
      );
      const legs = arr<Leg>(d.legs, (l) =>
        isObj(l)
          ? {
              mode: str(l.mode),
              duration: str(l.duration),
              how: Array.isArray(l.how) ? strs(l.how) : str(l.how) ? [str(l.how)] : [],
              travelMode: oneOf(l.travelMode, TRAVEL_MODES, ''),
              choice: oneOf(l.choice, TRANSPORT_KINDS, ''),
              shortlist: [...new Set(strs(l.shortlist))].filter((k): k is TransportKind => (TRANSPORT_KINDS as readonly string[]).includes(k)),
            }
          : null,
      );
      return {
        id: id(d.id, 'd'),
        date,
        title: str(d.title),
        base: str(d.base),
        stay: str(d.stay),
        areaIds: keepAreas(d.areaIds),
        international: str(d.international),
        local: str(d.local),
        plan: str(d.plan),
        stops,
        legs,
        tips: strs(d.tips),
        liveLinks: arr(d.liveLinks, link),
        infoBoxes: arr(d.infoBoxes, (b) => (isObj(b) && (str(b.title) || str(b.body)) ? { title: str(b.title), body: str(b.body) } : null)),
      };
    }),
    'd',
  );
  const dayIds = new Set(days.map((d) => d.id));
  const keepDays = (v: unknown) => strs(v).filter((d) => dayIds.has(d));

  // Plan order must be a permutation of the day ids, or nothing.
  let planOrder = strs(raw.planOrder);
  if (planOrder.length !== days.length || new Set(planOrder).size !== days.length || !planOrder.every((p) => dayIds.has(p))) {
    planOrder = [];
  }
  if (planOrder.every((p, i) => p === days[i].id)) planOrder = [];

  const bookings = dedupeIds(
    arr<Booking>(raw.bookings, (b) =>
      isObj(b) && str(b.title).trim()
        ? {
            id: id(b.id, 'b'),
            kind: str(b.kind),
            title: str(b.title).trim(),
            dateLine: str(b.dateLine),
            dayIds: keepDays(b.dayIds),
            status: oneOf(b.status, ['booked', 'todo', 'buy'] as const, 'todo'),
            ref: str(b.ref),
            details: str(b.details),
            seat: str(b.seat),
            notes: str(b.notes),
            mapQuery: str(b.mapQuery),
            attachmentIds: strs(b.attachmentIds),
            geo: geoOf(b.geo),
            ...clock(b.departs, 'departs'),
            ...text(b.from, 'from'),
            ...clock(b.arrives, 'arrives'),
            ...text(b.to, 'to'),
            ...(b.pinned === true ? { pinned: true as const } : {}),
          }
        : null,
    ),
    'b',
  );

  const checklist = dedupeIds(
    arr<ChecklistItem>(raw.checklist, (c) =>
      isObj(c) && str(c.text).trim() ? { id: id(c.id, 'c'), text: str(c.text).trim(), note: str(c.note), done: bool(c.done) } : null,
    ),
    'c',
  );

  const places = dedupeIds(
    arr<Place>(raw.places, (p) =>
      isObj(p) && str(p.name).trim()
        ? {
            id: id(p.id, 'p'),
            name: str(p.name).trim().slice(0, 160),
            category: oneOf(p.category, CATEGORIES, 'sight'),
            areaId: areaIds.has(str(p.areaId)) ? str(p.areaId) : '',
            url: safeUrl(p.url),
            lat: nullNum(p.lat),
            lng: nullNum(p.lng),
            note: str(p.note),
            tags: str(p.tags),
            list: str(p.list),
            visited: bool(p.visited),
            areaGuessed: bool(p.areaGuessed),
          }
        : null,
    ),
    'p',
  );
  const placeIds = new Set(places.map((p) => p.id));

  const mapLists =arr<MapList>(raw.mapLists, (m) => {
    if (!isObj(m)) return null;
    const url = safeUrl(m.url);
    return url ? { name: str(m.name) || 'Map', url, subtitle: str(m.subtitle), dayIds: keepDays(m.dayIds) } : null;
  });

  const shop = isObj(raw.shopping) ? raw.shopping : {};
  const shopping: Trip['shopping'] = {
    items: dedupeIds(
      arr<ShoppingItem>(shop.items, (s) =>
        isObj(s) && str(s.name).trim()
          ? {
              id: id(s.id, 'i'),
              name: str(s.name).trim(),
              // Older files had one shop as text.
              shops: Array.isArray(s.shops)
                ? arr<ShopRef>(s.shops, (r) =>
                    isObj(r) && (str(r.name).trim() || str(r.mapQuery).trim())
                      ? { id: id(r.id, 'sh'), name: str(r.name).trim(), mapQuery: str(r.mapQuery).trim(), placeId: placeIds.has(str(r.placeId)) ? str(r.placeId) : '' }
                      : null,
                  )
                : str(s.shop).trim()
                  ? [{ id: newId('sh'), name: str(s.shop).trim(), mapQuery: '', placeId: '' }]
                  : [],
              note: str(s.note),
              // Whose list it's on; empty means everyone's.
              forIds: strs(s.forIds).filter((t) => tIds.has(t)),
              areaIds: keepAreas(s.areaIds),
              areaManual: bool(s.areaManual),
              done: bool(s.done),
            }
          : null,
      ),
      'i',
    ),
    rules: arr(shop.rules, (r) =>
      isObj(r) && strs(r.keywords).length ? { keywords: strs(r.keywords), areaIds: keepAreas(r.areaIds), text: str(r.text) } : null,
    ),
    ideas: arr(shop.ideas, (r) => (isObj(r) && str(r.name).trim() ? { name: str(r.name).trim(), areaIds: keepAreas(r.areaIds) } : null)),
  };

  const pack = isObj(raw.packing) ? raw.packing : {};
  const bookingIds = new Set(bookings.map((b) => b.id));
  const packing: Trip['packing'] = {
    categories: strs(pack.categories).filter((c) => c.trim()),
    items: dedupeIds(
      arr<PackingItem>(pack.items, (k) => {
        if (!isObj(k) || !str(k.name).trim()) return null;
        let who = strs(k.travellerIds).filter((t) => tIds.has(t));
        if (!who.length) who = travellers.map((t) => t.id);
        return tidyPacker({
          id: id(k.id, 'k'),
          name: str(k.name).trim(),
          category: str(k.category) || 'Other',
          travellerIds: who,
          shared: bool(k.shared),
          // Its packer has left the trip, and what they packed with them.
          packedBy: str(k.packer) && !tIds.has(str(k.packer)) ? [] : strs(k.packedBy).filter((t) => who.includes(t)),
          ...(tIds.has(str(k.packer)) ? { packer: str(k.packer) } : {}),
          // Checked against the bags below, once they are read.
          ...(isObj(k.bagIds) ? { bagIds: k.bagIds as Record<string, string> } : {}),
        });
      }),
      'k',
    ),
    ideas: arr(pack.ideas, (g) => (isObj(g) && str(g.category) ? { category: str(g.category), items: strs(g.items) } : null)),
    bags: dedupeIds(
      arr<Bag>(pack.bags, (b) => {
        if (!isObj(b) || !tIds.has(str(b.travellerId))) return null;
        const w = nullNum(b.weightKg);
        return {
          id: id(b.id, 'bag'),
          name: str(b.name).trim().slice(0, 60),
          travellerId: str(b.travellerId),
          kind: oneOf(b.kind, BAG_KINDS, 'checked'),
          weightKg: w !== null && w >= 0 && w < 200 ? Math.round(w * 10) / 10 : null,
          photoId: str(b.photoId).slice(0, 80),
          tracker: bool(b.tracker),
        };
      }),
      'bag',
    ),
    allowances: dedupeIds(
      arr<BagAllowance>(pack.allowances, (a) => {
        if (!isObj(a)) return null;
        const kg = nullNum(a.kg);
        const pieces = Math.max(0, Math.min(9, Math.round(Number(a.pieces) || 0)));
        return {
          id: id(a.id, 'al'),
          travellerId: tIds.has(str(a.travellerId)) ? str(a.travellerId) : '',
          kind: oneOf(a.kind, BAG_KINDS, 'checked'),
          pieces,
          kg: kg !== null && kg > 0 && kg < 200 ? kg : null,
          bookingId: bookingIds.has(str(a.bookingId)) ? str(a.bookingId) : '',
        };
      }),
      'al',
    ),
  };
  for (const k of packing.items) if (!packing.categories.includes(k.category)) packing.categories.push(k.category);
  // Which bag each item goes in: only people who need it ('' for a shared item), only bags that exist.
  const bagIds = new Set(packing.bags.map((b) => b.id));
  for (const k of packing.items) {
    const src = k.bagIds ?? {};
    delete k.bagIds;
    const keys = k.shared ? [''] : k.travellerIds;
    const kept = Object.fromEntries(keys.flatMap((t) => (typeof src[t] === 'string' && bagIds.has(src[t]) ? [[t, src[t]]] : [])));
    if (Object.keys(kept).length) k.bagIds = kept;
  }

  const expenseCategories = Array.isArray(raw.expenseCategories)
    ? dedupeIds(
        arr<ExpenseCategory>(raw.expenseCategories, (c) =>
          isObj(c) && str(c.name).trim() ? { id: id(c.id, 'cat'), name: str(c.name).trim().slice(0, 40), emoji: str(c.emoji).trim().slice(0, 8) } : null,
        ),
        'cat',
      )
    : DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ ...c }));
  const catIds = new Set(expenseCategories.map((c) => c.id));

  const expenses = dedupeIds(
    arr<Expense>(raw.expenses, (e) => {
      // "What for" is optional: business or category may be all there is.
      if (!isObj(e)) return null;
      const paidBy = str(e.paidBy);
      if (!tIds.has(paidBy)) return null;
      const shares: Record<string, number> = {};
      if (isObj(e.shares)) for (const [k, v] of Object.entries(e.shares)) if (tIds.has(k)) shares[k] = Math.max(0, num(v));
      const cur = currency(e.currency, baseCurrency);
      if (!currencies.includes(cur)) currencies.push(cur);
      return {
        id: id(e.id, 'e'),
        date: isIsoDate(e.date) ? (e.date as string) : '',
        what: str(e.what).trim(),
        currency: cur,
        amount: Math.max(0, num(e.amount)),
        paidBy,
        shares,
        receiptIds: strs(e.receiptIds),
        createdAt: num(e.createdAt, Date.now()),
        business: str(e.business).trim().slice(0, 80),
        category: catIds.has(str(e.category)) ? str(e.category) : '',
        method: oneOf(e.method, ['cash', 'card'] as const, 'card'),
        rate: rateOf(e.rate),
        charged: chargedOf(e.charged),
      };
    }),
    'e',
  );

  const rates: Record<string, CurrencyRates> = {};
  if (isObj(raw.rates)) {
    for (const [k, v] of Object.entries(raw.rates)) {
      const c = currency(k, '');
      if (!c || c === baseCurrency || !isObj(v)) continue;
      const pos = (x: unknown) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0);
      if (pos(v.cash)) rates[c] = { base: currency(v.base, baseCurrency), cash: pos(v.cash) };
    }
  }

  const pb = isObj(raw.phrasebook) ? raw.phrasebook : {};
  const phrasebook: Phrasebook = {
    language: str(pb.language),
    languageName: str(pb.languageName),
    groups: arr(pb.groups, (g) =>
      isObj(g) && str(g.name)
        ? {
            name: str(g.name),
            phrases: arr(g.phrases, (p) => {
              if (Array.isArray(p)) p = { en: p[0], local: p[1], roman: p[2] };
              return isObj(p) && (str(p.en) || str(p.local)) ? { en: str(p.en), local: str(p.local), roman: str(p.roman) } : null;
            }),
          }
        : null,
    ),
    taxiCards: arr(pb.taxiCards, (t) =>
      isObj(t) && (str(t.name) || str(t.local)) ? { name: str(t.name), local: str(t.local), address: str(t.address) } : null,
    ),
    emergency: arr(pb.emergency, (x) => (isObj(x) && str(x.label) ? { label: str(x.label), number: str(x.number) } : null)),
    emergencyNotes: str(pb.emergencyNotes).slice(0, 2000),
  };

  const toConfirm = dedupeIds(
    arr<ToConfirmItem>(raw.toConfirm, (t) =>
      isObj(t) && str(t.title).trim()
        ? {
            id: id(t.id, 'q'),
            title: str(t.title).trim(),
            status: oneOf(t.status, CONFIRM, 'no'),
            notes: str(t.notes),
            sources: arr(t.sources, link),
            dayId: dayIds.has(str(t.dayId)) ? str(t.dayId) : '',
            done: bool(t.done),
          }
        : null,
    ),
    'q',
  );

  const now = Date.now();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: id(raw.id, 'trip'),
    name: name.slice(0, 80),
    subtitle: str(raw.subtitle),
    cover: str(raw.cover).slice(0, 80),
    coverPosition: oneOf(raw.coverPosition, ['top', 'center', 'bottom'] as const, 'center'),
    startDate,
    endDate,
    baseCurrency,
    currencies,
    rates,
    expenseCategories,
    travellers,
    areas,
    days,
    planOrder,
    bookings,
    ...(raw.bookingsByHand === true ? { bookingsByHand: true as const } : {}),
    checklist,
    places,
    mapLists,
    shopping,
    packing,
    expenses,
    phrasebook,
    toConfirm,
    createdAt: num(raw.createdAt, now),
    updatedAt: num(raw.updatedAt, now),
  };
}

/** Parse the text of an exported .json file. Accepts a bare trip too. */
export function parseTripFile(text: string): Trip {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new TripFileError('This isn’t a valid JSON file.');
  }
  if (isObj(data) && data.format === FILE_FORMAT) {
    if (num(data.schemaVersion, 1) > SCHEMA_VERSION) migrateTrip(data);
    return normalizeTrip(data.trip);
  }
  if (isObj(data) && 'days' in data && 'name' in data) return normalizeTrip(data);
  throw new TripFileError('This file isn’t a trip exported from this app.');
}

export function toTripFile(trip: Trip): TripFile {
  return { format: FILE_FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), trip };
}

/** An optional HH:MM time, left out when missing or not a time. */
function clock(v: unknown, k: string): Record<string, string> {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(str(v).trim());
  return m ? { [k]: m[1].padStart(2, '0') + ':' + m[2] } : {};
}

/** An optional short text, left out when empty. */
function text(v: unknown, k: string): Record<string, string> {
  const t = str(v).trim().slice(0, 80);
  return t ? { [k]: t } : {};
}
