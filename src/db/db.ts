import Dexie, { type EntityTable } from 'dexie';
import { DEFAULT_EXPENSE_CATEGORIES, type Attachment, type Expense, type ShoppingItem, type Trip } from '../model/schema';
import { newId } from '../model/util';
import demoJson from '../model/demo-trip.json';

const demo = demoJson as unknown as Pick<Trip, 'id' | 'baseCurrency' | 'currencies' | 'rates'> & {
  expenses: (Pick<Expense, 'id' | 'amount' | 'currency' | 'method' | 'charged' | 'business' | 'category'>)[];
};

export interface MetaRow {
  key: string;
  value: unknown;
}

/** Everything lives on this device, in IndexedDB. Nothing is sent anywhere. */
export class TravelDB extends Dexie {
  trips!: EntityTable<Trip, 'id'>;
  attachments!: EntityTable<Attachment, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;

  constructor(name = 'travel-companion') {
    super(name);
    this.version(1).stores({
      trips: 'id, name, startDate, updatedAt',
      attachments: 'id, tripId',
      meta: 'key',
    });
    // v2: trips gained a cover photo. Fill the new fields on trips saved before.
    this.version(2).upgrade((tx) =>
      tx.table('trips').toCollection().modify((t: Partial<Trip>) => {
        if (typeof t.cover !== 'string') t.cover = t.id?.startsWith('demo-lisbon-porto') ? 'builtin:lisbon' : '';
        if (!t.coverPosition) t.coverPosition = 'center';
      }),
    );
    // v3: payment method and exchange rates on expenses.
    this.version(3).upgrade((tx) =>
      tx.table('trips').toCollection().modify((t: Partial<Trip>) => {
        if (!t.rates || typeof t.rates !== 'object') t.rates = {};
        for (const e of t.expenses ?? []) {
          if (e.method !== 'cash' && e.method !== 'card') e.method = 'card';
          if (e.rate === undefined) e.rate = null;
        }
      }),
    );
    // v4: card payments record the charged amount instead of a card rate;
    // expenses gain business and category.
    this.version(4).upgrade((tx) =>
      tx.table('trips').toCollection().modify((t: Trip) => {
        const old = (t.rates ?? {}) as Record<string, { base: string; cash?: number; card?: number }>;
        if (!Array.isArray(t.expenseCategories)) t.expenseCategories = DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ ...c }));
        for (const e of t.expenses ?? []) {
          if (typeof e.business !== 'string') e.business = '';
          if (typeof e.category !== 'string') e.category = '';
          if (e.charged === undefined) {
            // Turn an old card rate into the amount it implied.
            const r = old[e.currency];
            e.charged =
              e.method === 'card' && e.currency !== t.baseCurrency && r?.card && r.base === t.baseCurrency
                ? { base: r.base, amount: Math.round((e.amount / r.card) * 100) / 100 }
                : null;
          }
        }
        const rates: Trip['rates'] = {};
        for (const [c, r] of Object.entries(old)) if (r?.cash) rates[c] = { base: r.base, cash: r.cash };
        t.rates = rates;
      }),
    );
    // v7: stops and bookings can have a map position (v6 was a dev-only draft of this).
    this.version(7).upgrade((tx) =>
      tx.table('trips').toCollection().modify((t: Trip) => {
        // The demo trip gets its built-in locations; everything else starts unplaced.
        const demo = t.id === (demoJson as { id: string }).id ? (demoJson as unknown as Trip) : null;
        const demoStops = new Map(demo?.days.flatMap((d) => d.stops.map((s) => [s.id, s.geo])) ?? []);
        const demoBookings = new Map(demo?.bookings.map((b) => [b.id, b.geo]) ?? []);
        for (const d of t.days ?? []) for (const s of d.stops ?? []) s.geo ??= demoStops.get(s.id) ?? null;
        for (const b of t.bookings ?? []) b.geo ??= demoBookings.get(b.id) ?? null;
      }),
    );
    // v8: shopping items list several shops instead of one shop name.
    this.version(8).upgrade((tx) =>
      tx.table('trips').toCollection().modify((t: Trip & { shopping: { items: (ShoppingItem & { shop?: string })[] } }) => {
        for (const it of t.shopping?.items ?? []) {
          if (!Array.isArray(it.shops)) {
            const name = (it.shop ?? '').trim();
            it.shops = name ? [{ id: newId('sh'), name, mapQuery: '', placeId: '' }] : [];
          }
          delete it.shop;
        }
      }),
    );
    // v10: notes on the emergency card.
    this.version(10).upgrade((tx) =>
      tx.table('trips').toCollection().modify((t: Trip) => {
        if (t.phrasebook) t.phrasebook.emergencyNotes ??= '';
      }),
    );
    // v11: a chosen way to travel between stops, and a shortlist of ways.
    this.version(11).upgrade((tx) =>
      tx.table('trips').toCollection().modify((t: Trip) => {
        for (const d of t.days ?? []) for (const l of d.legs ?? []) {
          l.choice ??= '';
          l.shortlist ??= [];
        }
      }),
    );
    // v9: luggage (bags, allowances) and whose shopping list an item is on.
    this.version(9).upgrade((tx) =>
      tx.table('trips').toCollection().modify((t: Trip) => {
        t.packing.bags ??= [];
        t.packing.allowances ??= [];
        for (const it of t.shopping?.items ?? []) it.forIds ??= [];
        if (t.id === demo.id)
          for (const b of t.bookings)
            if ((b.id === 'b-out' || b.id === 'b-home') && !/baggage/i.test(b.details))
              b.details = `${b.details} Baggage: 1 x 23kg checked bag each. Cabin: 1 piece up to 8 kg.`.trim();
      }),
    );
    // v5: the demo trip now uses BND as home currency, with EUR card charges.
    this.version(5).upgrade((tx) =>
      tx.table('trips').toCollection().modify((t: Trip) => {
        if (t.id !== demo.id || t.baseCurrency !== 'EUR') return;
        t.baseCurrency = demo.baseCurrency;
        t.currencies = [...new Set([...demo.currencies, ...t.currencies.filter((c) => c !== 'GBP')])];
        t.rates = { ...demo.rates };
        for (const e of t.expenses) {
          const d = demo.expenses.find((x) => x.id === e.id && x.amount === e.amount && x.currency === e.currency);
          if (d) Object.assign(e, { method: d.method, charged: d.charged, rate: null, business: e.business || d.business, category: e.category || d.category });
        }
      }),
    );
  }
}

export let db = new TravelDB();

/** For tests: point the app at a fresh database. */
export function useDatabase(next: TravelDB) {
  db = next;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}

export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}
