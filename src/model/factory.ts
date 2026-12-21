import { DEFAULT_EXPENSE_CATEGORIES, MAX_TRAVELLERS, SCHEMA_VERSION, type Day, type IsoDate, type Traveller, type Trip } from './schema';
import { blankDay, emptyPhrasebook } from './validate';
import { addDays, dateRange, daysBetween, fmtDate, isIsoDate, newId } from './util';

export const DEFAULT_PACKING_CATEGORIES = [
  'Documents and money',
  'Clothing',
  'Electronics',
  'Toiletries and medicine',
  'Other',
];

export const DEFAULT_PACKING_IDEAS = [
  { category: 'Documents and money', items: ['Passport', 'Bookings saved offline', 'Travel insurance details', 'Bank card with low foreign fees', 'Some local cash'] },
  { category: 'Clothing', items: ['Comfortable walking shoes', 'Light jacket', 'Socks and underwear'] },
  { category: 'Electronics', items: ['Phone and charger', 'Power bank (carry-on only)', 'Plug adapter', 'eSIM or roaming set up'] },
  { category: 'Toiletries and medicine', items: ['Personal medicines', 'Painkillers and plasters', 'Sunscreen'] },
  { category: 'Other', items: ['Foldable bag for shopping', 'Reusable water bottle'] },
];

export function makeTraveller(name: string): Traveller {
  const n = name.trim();
  return { id: newId('t'), name: n, short: n.slice(0, 3) };
}

export interface NewTripInput {
  name: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  travellerNames: string[];
}

export function createTrip(input: NewTripInput): Trip {
  const travellers = input.travellerNames.map((n) => n.trim()).filter(Boolean).slice(0, MAX_TRAVELLERS).map(makeTraveller);
  if (!travellers.length) throw new Error('Add at least one traveller.');
  const now = Date.now();
  const base = input.baseCurrency.toUpperCase();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('trip'),
    name: input.name.trim(),
    subtitle: '',
    cover: '',
    coverPosition: 'center',
    startDate: input.startDate,
    endDate: input.endDate,
    baseCurrency: base,
    currencies: [base],
    rates: {},
    expenseCategories: DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ ...c })),
    travellers,
    areas: [],
    days: dateRange(input.startDate, input.endDate).map(blankDay),
    planOrder: [],
    bookings: [],
    checklist: [],
    places: [],
    mapLists: [],
    shopping: { items: [], rules: [], ideas: [] },
    packing: { categories: [...DEFAULT_PACKING_CATEGORIES], items: [], ideas: structuredClone(DEFAULT_PACKING_IDEAS), bags: [], allowances: [] },
    expenses: [],
    phrasebook: emptyPhrasebook(),
    toConfirm: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** Days that would be dropped by changing the dates, and still have content. */
export function daysLostByResize(trip: Trip, start: string, end: string): Day[] {
  return trip.days.filter((d) => (d.date < start || d.date > end) && dayHasContent(d));
}

export function dayHasContent(d: Day): boolean {
  return !!(d.title || d.plan || d.stops.length || d.tips.length || d.liveLinks.length || d.infoBoxes.length);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = '(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)';
const MON = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*';

/**
 * Move written dates like "Wed 12 May" or "12 → 15 May" by `delta` days, so a
 * booking's date line still matches after the trip moves. `start` is the
 * trip's first day, used to work out the year of each date.
 */
export function shiftDateText(text: string, start: IsoDate, delta: number): string {
  const y0 = Number(start.slice(0, 4)), m0 = Number(start.slice(5, 7)) - 1;
  // A month earlier in the year than the trip's start belongs to the next year (Dec → Jan trips).
  const iso = (d: string, m: string) => `${MONTHS.indexOf(m) < m0 ? y0 + 1 : y0}-${String(MONTHS.indexOf(m) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`;
  const day = (s: IsoDate) => String(Number(s.slice(8)));
  const mon = (s: IsoDate) => MONTHS[Number(s.slice(5, 7)) - 1];
  const wd = (s: IsoDate) => fmtDate(s, { weekday: 'short' });
  // One pass: "12 → 15 May" (a range within a month), "Wed 12 May" or "12 May".
  const re = new RegExp(`(?:(${WD})\\s+)?\\b(\\d{1,2})(?:(\\s*(?:→|–|-|to)\\s*)(\\d{1,2}))? ${MON}\\b`, 'g');
  return text.replace(re, (all, w: string | undefined, a: string, sep: string | undefined, b: string | undefined, m: string) => {
    if (b !== undefined && sep !== undefined) {
      const A = addDays(iso(a, m), delta), B = addDays(iso(b, m), delta);
      if (!isIsoDate(A) || !isIsoDate(B)) return all;
      const left = `${w ? wd(A) + ' ' : ''}${day(A)}${mon(A) === mon(B) ? '' : ' ' + mon(A)}`;
      return `${left}${sep}${day(B)} ${mon(B)}`;
    }
    const D = addDays(iso(a, m), delta);
    if (!isIsoDate(D)) return all;
    return `${w ? wd(D) + ' ' : ''}${day(D)} ${mon(D)}`;
  });
}

/** Move the whole trip so it starts on `start`, keeping every plan on its day. */
export function moveTrip(trip: Trip, start: IsoDate): Trip {
  const delta = daysBetween(trip.startDate, start);
  if (!delta) return trip;
  return {
    ...trip,
    startDate: addDays(trip.startDate, delta),
    endDate: addDays(trip.endDate, delta),
    days: trip.days.map((d) => ({ ...d, date: addDays(d.date, delta) })),
    bookings: trip.bookings.map((b) => ({ ...b, dateLine: shiftDateText(b.dateLine, trip.startDate, delta) })),
    expenses: trip.expenses.map((e) => (e.date ? { ...e, date: addDays(e.date, delta) } : e)),
  };
}

/**
 * Change the trip dates. Days keep their content by date; new dates get
 * blank days. References to removed days are cleaned up.
 */
export function resizeDays(trip: Trip, start: string, end: string): Trip {
  const old = new Map(trip.days.map((d) => [d.date, d]));
  const days = dateRange(start, end).map((date) => old.get(date) ?? blankDay(date));
  const keep = new Set(days.map((d) => d.id));
  const keepIds = (ids: string[]) => ids.filter((i) => keep.has(i));
  return {
    ...trip,
    startDate: start,
    endDate: end,
    days,
    planOrder: [],
    bookings: trip.bookings.map((b) => ({ ...b, dayIds: keepIds(b.dayIds) })),
    mapLists: trip.mapLists.map((m) => ({ ...m, dayIds: keepIds(m.dayIds) })),
    toConfirm: trip.toConfirm.map((t) => ({ ...t, dayId: keep.has(t.dayId) ? t.dayId : '' })),
  };
}

/** Why a traveller can't be removed, or '' if they can. */
export function travellerInUse(trip: Trip, travellerId: string): string {
  const n = trip.expenses.filter((e) => e.paidBy === travellerId || (e.shares[travellerId] ?? 0) > 0).length;
  return n ? `They’re on ${n} expense${n === 1 ? '' : 's'}. Edit or delete those first.` : '';
}

export function removeTraveller(trip: Trip, travellerId: string): Trip {
  return {
    ...trip,
    travellers: trip.travellers.filter((t) => t.id !== travellerId),
    packing: {
      ...trip.packing,
      items: trip.packing.items
        .map((k) => ({
          ...k,
          travellerIds: k.travellerIds.filter((t) => t !== travellerId),
          packedBy: k.packedBy.filter((t) => t !== travellerId),
        }))
        .filter((k) => k.travellerIds.length),
    },
    expenses: trip.expenses.map((e) => {
      const shares = { ...e.shares };
      delete shares[travellerId];
      return { ...e, shares };
    }),
  };
}

/**
 * Deep copy with a new trip id. Item ids stay the same (they are only
 * unique within a trip); attachment ids are remapped by the caller.
 */
export function duplicateTrip(trip: Trip, name: string): Trip {
  const now = Date.now();
  return { ...structuredClone(trip), id: newId('trip'), name, createdAt: now, updatedAt: now };
}
