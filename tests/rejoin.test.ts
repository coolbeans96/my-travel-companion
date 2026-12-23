import { afterEach, describe, expect, it, vi } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip } from '../src/model/validate';
import type { Trip } from '../src/model/schema';

// A pretend online store. Live updates never arrive, like a very slow connection.
const online = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }));
vi.mock('firebase/auth', () => ({
  indexedDBLocalPersistence: {},
  initializeAuth: () => ({ authStateReady: async () => {}, currentUser: { uid: 'me' } }),
  signInAnonymously: async () => {},
}));
vi.mock('firebase/firestore', () => {
  const ref = (_: unknown, ...p: string[]) => ({ path: p.join('/') });
  const snap = (path: string) => ({ exists: () => online.has(path), data: () => online.get(path) });
  return {
    Bytes: {}, collection: ref, doc: ref, deleteField: () => undefined, initializeFirestore: () => ({}), memoryLocalCache: () => ({}),
    onSnapshot: () => () => {},
    getDoc: async (r: { path: string }) => snap(r.path),
    getDocs: async () => [], setDoc: async () => {}, updateDoc: async () => {}, deleteDoc: async () => {}, writeBatch: () => ({}),
    runTransaction: async (_: unknown, fn: (tx: unknown) => unknown) => fn({
      get: async (r: { path: string }) => snap(r.path),
      set: (r: { path: string }, v: Record<string, unknown>) => { online.set(r.path, v); },
    }),
  };
});

import { db } from '../src/db/db';
import { joinTrip, localTripId, splitTrip } from '../src/sync/model';
import { getShare, putShare } from '../src/sync/state';
import { forget, requestJoin, start, syncNow } from '../src/sync/engine';

vi.stubGlobal('navigator', { onLine: true });
vi.stubGlobal('addEventListener', () => {});

const SHARE = 'share-1';
const id = localTripId(SHARE);
const trip = (title: string): Trip => {
  const t = normalizeTrip(structuredClone(demo));
  t.id = id;
  t.days[0].title = title;
  return t;
};
const putOnline = (t: Trip) => {
  online.set(`shares/${SHARE}`, { owner: 'ben', members: { ben: {}, me: {} } });
  online.set(`shares/${SHARE}/requests/me`, { status: 'approved' });
  for (const [k, json] of Object.entries(splitTrip(t))) online.set(`shares/${SHARE}/sections/${k}`, { json });
};
const onlineTitle = () => {
  const s = Object.fromEntries([...online].filter(([k]) => k.includes('/sections/')).map(([k, v]) => [k.split('/').pop()!, String(v.json)]));
  return joinTrip(id, s).days[0].title;
};

describe('rejoining a shared trip', () => {
  afterEach(() => forget(id));

  it('takes the group’s version, never overwriting it with an old copy', async () => {
    await start();
    putOnline(trip('Newer plan'));
    await db.trips.put(trip('Old plan'));
    await requestJoin(SHARE, 'code', 'Me');
    await vi.waitFor(async () => expect((await db.trips.get(id))?.days[0].title).toBe('Newer plan'), 5000);
    expect(onlineTitle()).toBe('Newer plan');

    // Edits made after that are sent as usual.
    await db.trips.put(trip('My edit'));
    await vi.waitFor(() => expect(onlineTitle()).toBe('My edit'), 5000);
  }, 15000);

  it('still sends the owner’s own version', async () => {
    putOnline(trip('Online plan'));
    await db.trips.put(trip('Owner’s plan'));
    await requestJoin(SHARE, 'code', 'Me');
    await putShare(id, { ...(await getShare(id))!, role: 'owner' });
    syncNow(id);
    await vi.waitFor(() => expect(onlineTitle()).toBe('Owner’s plan'), 5000);
  }, 15000);
});
