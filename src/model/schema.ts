/**
 * Trip data model. A trip is one self-contained JSON document; photos
 * (tickets, receipts) live separately as blobs and are referenced by id.
 *
 * Bump SCHEMA_VERSION when the shape changes and add a step to
 * migrateTrip() in validate.ts so old exports still import.
 */
export const SCHEMA_VERSION = 1;
export const FILE_FORMAT = 'travel-companion-trip';
export const MAX_TRAVELLERS = 6;

export type Id = string;
/** ISO date, YYYY-MM-DD */
export type IsoDate = string;

export interface Traveller {
  id: Id;
  name: string;
  /** 1–3 characters shown on tight buttons, e.g. "F" or "Ana" */
  short: string;
}

export interface LinkItem {
  label: string;
  url: string;
}

/** A named part of the trip used to match places and shopping to days. */
export interface Area {
  id: Id;
  name: string;
  /** Centre and radius for matching imported places by coordinates. */
  lat?: number;
  lng?: number;
  radiusKm?: number;
  /** Words (any language) that identify places in this area by name or address. */
  keywords: string[];
  /** Where to shop here, shown as a suggestion on shopping items. */
  shopHint?: string;
}

export type TravelMode = 'walking' | 'transit' | 'driving' | 'bicycling' | '';

export interface Stop {
  id: Id;
  /** Free text: "07:30", "~11:55", "17:00–18:30" */
  time: string;
  name: string;
  /** Google Maps search text; falls back to name when empty. */
  mapQuery: string;
  notes: string;
  /** Where it is on the in-app map, or null if not found yet. */
  geo: GeoPin | null;
  /** Ticked off on the day. Left out when not done. */
  done?: boolean;
}

/**
 * A map position. `query` is the text it was looked up from, so it can be
 * looked up again when the name changes; `manual` pins (dragged, or read
 * from a pasted link) are never replaced automatically.
 */
export interface GeoPin {
  lat: number;
  lng: number;
  query: string;
  manual: boolean;
}

/** Ways to get between stops that the app offers. */
export type TransportKind = 'walk' | 'transit' | 'taxi' | 'drive' | 'cycle';

/** Leg i connects stop i to stop i+1. */
export interface Leg {
  mode: string;
  duration: string;
  /** One or more options; "Train: ..." renders "Train" as a heading. */
  how: string[];
  travelMode: TravelMode;
  /** The way chosen from the offered ones, or '' (none, or typed by hand). */
  choice: TransportKind | '';
  /** Ways marked to decide between later. */
  shortlist: TransportKind[];
}

export interface InfoBox {
  title: string;
  /** Plain text; each line becomes a paragraph or bullet. */
  body: string;
}

export interface Day {
  id: Id;
  date: IsoDate;
  title: string;
  base: string;
  stay: string;
  areaIds: Id[];
  international: string;
  local: string;
  plan: string;
  stops: Stop[];
  legs: Leg[];
  tips: string[];
  liveLinks: LinkItem[];
  infoBoxes: InfoBox[];
}

/** `todo`: book ahead. `buy`: can only be bought on the day itself. */
export type BookingStatus = 'booked' | 'todo' | 'buy';

export interface Booking {
  id: Id;
  kind: string;
  title: string;
  /** Top line of the ticket, e.g. "Fri 14 May · Lisbon T1" */
  dateLine: string;
  dayIds: Id[];
  status: BookingStatus;
  ref: string;
  details: string;
  seat: string;
  notes: string;
  mapQuery: string;
  attachmentIds: Id[];
  geo: GeoPin | null;
  /** Flights and trains: departure and arrival time (HH:MM) and place. Each left out when empty. */
  departs?: string;
  from?: string;
  arrives?: string;
  to?: string;
  /** Pinned to the top of the Bookings list. Left out when not pinned. */
  pinned?: true;
}

export interface ChecklistItem {
  id: Id;
  text: string;
  note: string;
  done: boolean;
}

export type PlaceCategory = 'food' | 'sight' | 'shop' | 'stay';

export interface Place {
  id: Id;
  name: string;
  category: PlaceCategory;
  areaId: Id | '';
  url: string;
  lat: number | null;
  lng: number | null;
  note: string;
  tags: string;
  /** The Google Maps list or KML folder it came from. */
  list: string;
  visited: boolean;
  /** True when the area was guessed from the name rather than coordinates. */
  areaGuessed: boolean;
}

/** A shop that sells an item. With a map link or search it also appears in Places. */
export interface ShopRef {
  id: Id;
  name: string;
  /** Google Maps link or search text; empty for a name only. */
  mapQuery: string;
  /** The place made for it in Places, if any. */
  placeId: Id | '';
}

export interface ShoppingItem {
  id: Id;
  name: string;
  shops: ShopRef[];
  note: string;
  /** Whose shopping list it's on; empty = everyone's. */
  forIds: Id[];
  areaIds: Id[];
  /** True once the user picked the area themselves. */
  areaManual: boolean;
  done: boolean;
}

export interface ShopRule {
  /** Matched case-insensitively against item name and shop. */
  keywords: string[];
  areaIds: Id[];
  text: string;
}

export interface ShopIdea {
  name: string;
  areaIds: Id[];
}

export interface PackingItem {
  id: Id;
  name: string;
  category: string;
  /** Who needs one. */
  travellerIds: Id[];
  /** Shared: one of travellerIds packing it is enough. */
  shared: boolean;
  /** Travellers who have packed it. Only people who need it: see packer.ts. */
  packedBy: Id[];
  /**
   * A named person packs it, who may not need it themselves. Left out for
   * "each their own" and "anyone". Older versions of the app drop this.
   */
  packer?: Id;
  /**
   * Which bag it goes in, per person who needs it (traveller id → bag id).
   * A shared item has one bag for everyone, under the key ''. Any bag on
   * the trip may be used, so Ana can pack Ben's jacket. Left out when empty.
   */
  bagIds?: Record<Id, Id>;
}

export type BagKind = 'checked' | 'cabin' | 'personal';

/** A piece of luggage and what it weighs. */
export interface Bag {
  id: Id;
  name: string;
  travellerId: Id;
  kind: BagKind;
  /** Kilograms; null until weighed. */
  weightKg: number | null;
  /** A photo of the bag (attachment id), to describe it if it goes missing. */
  photoId: Id | '';
  /** An AirTag or other tracker is inside. */
  tracker: boolean;
}

/**
 * What the airline allows. pieces > 0: that many bags, kg is per bag.
 * pieces = 0: any number of bags, kg is the total.
 */
export interface BagAllowance {
  id: Id;
  /** '' = each traveller. */
  travellerId: Id | '';
  kind: BagKind;
  pieces: number;
  kg: number | null;
  /** The booking it was read from, if any. */
  bookingId: Id | '';
}

export interface PackingIdeaGroup {
  category: string;
  items: string[];
}

export interface Expense {
  id: Id;
  date: IsoDate | '';
  /** Older expenses only; new ones go by their note or category. */
  what: string;
  currency: string;
  amount: number;
  paidBy: Id;
  /** Each traveller's share, in the expense currency. */
  shares: Record<Id, number>;
  receiptIds: Id[];
  createdAt: number;
  /** Shown as "Note": the shop paid, or anything else worth noting. */
  business: string;
  /** An ExpenseCategory id, or '' for none. */
  category: string;
  method: PaymentMethod;
  /**
   * Cash only: a rate typed for this payment (that money changer).
   * null means use the trip's cash rate for this currency.
   */
  rate: ExchangeRate | null;
  /**
   * Card only, foreign currency: what the card was actually charged, in the
   * trip's base currency (from the bank app). null until known.
   */
  charged: { base: string; amount: number } | null;
}

export interface ExpenseCategory {
  id: Id;
  name: string;
  emoji: string;
}

export const DEFAULT_EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  { id: 'food', name: 'Food & Drink', emoji: '🍜' },
  { id: 'shopping', name: 'Shopping', emoji: '🛍️' },
  { id: 'transport', name: 'Transport', emoji: '🚆' },
  { id: 'tour', name: 'Tour', emoji: '🎟️' },
];

export type PaymentMethod = 'cash' | 'card';

/** "1 <base> = perBase <currency>", e.g. 1 BND = 112.5 JPY. Kept with the base it was quoted against. */
export interface ExchangeRate {
  base: string;
  perBase: number;
}

/** Trip-wide cash rate per foreign currency (card payments record the charged amount instead). */
export interface CurrencyRates {
  base: string;
  cash: number;
}

export interface Phrase {
  en: string;
  local: string;
  roman: string;
}

export interface TaxiCard {
  name: string;
  local: string;
  address: string;
}

export interface Phrasebook {
  /** BCP 47 code for the local language, e.g. "ja", "pt-PT" */
  language: string;
  languageName: string;
  groups: { name: string; phrases: Phrase[] }[];
  taxiCards: TaxiCard[];
  emergency: { label: string; number: string }[];
  /** Shown on the emergency card: allergies, insurance policy, someone to call at home. */
  emergencyNotes: string;
}

export type ConfirmStatus = 'ok' | 'part' | 'no';

export interface ToConfirmItem {
  id: Id;
  title: string;
  status: ConfirmStatus;
  notes: string;
  sources: LinkItem[];
  dayId: Id | '';
  done: boolean;
}

export interface MapList {
  name: string;
  url: string;
  subtitle: string;
  dayIds: Id[];
}

export interface Trip {
  schemaVersion: number;
  id: Id;
  name: string;
  subtitle: string;
  /**
   * Header photo: '' for none, an attachment id for the user's own photo,
   * or 'builtin:<name>' for an illustration bundled with the app.
   */
  cover: string;
  /** Which part of the photo to keep when it is cropped to the header. */
  coverPosition: 'top' | 'center' | 'bottom';
  startDate: IsoDate;
  endDate: IsoDate;
  baseCurrency: string;
  /** Currencies offered on the expense form; baseCurrency is always included. */
  currencies: string[];
  /** Exchange rates by currency code, used to settle up in baseCurrency. 0 = not set. */
  rates: Record<string, CurrencyRates>;
  expenseCategories: ExpenseCategory[];
  travellers: Traveller[];
  areas: Area[];
  /** One per date from startDate to endDate, in date order. */
  days: Day[];
  /**
   * Day swap: planOrder[i] is the id of the day whose plan is shown on
   * days[i]'s date. Absent or empty means the original order.
   */
  planOrder: Id[];
  bookings: Booking[];
  /** Bookings show in the order of the list (someone rearranged them), not by date. Left out when by date. */
  bookingsByHand?: true;
  checklist: ChecklistItem[];
  places: Place[];
  mapLists: MapList[];
  shopping: { items: ShoppingItem[]; rules: ShopRule[]; ideas: ShopIdea[] };
  packing: { categories: string[]; items: PackingItem[]; ideas: PackingIdeaGroup[]; bags: Bag[]; allowances: BagAllowance[] };
  expenses: Expense[];
  phrasebook: Phrasebook;
  toConfirm: ToConfirmItem[];
  createdAt: number;
  updatedAt: number;
}

/** Stored attachment (ticket or receipt image, or a PDF). */
export interface Attachment {
  id: Id;
  tripId: Id;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  createdAt: number;
}

/** What an exported .json file contains. */
export interface TripFile {
  format: typeof FILE_FORMAT;
  schemaVersion: number;
  exportedAt: string;
  trip: Trip;
}
