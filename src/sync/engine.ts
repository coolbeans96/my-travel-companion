/**
 * Live sharing through Firebase. Loaded only when a trip is shared or joined.
 *
 * Every phone that may edit sends its changes; every phone receives everyone
 * else's. Each phone remembers the version of each section it last agreed on
 * online (its "base"), so both directions can be merged item by item
 * (see merge.ts). Sending happens in a transaction: if someone else saved in
 * the meantime, their version is merged in first, so nothing is overwritten.
 *
 * Changes made offline simply stay on the phone (it differs from its base)
 * and are sent when it's back online. Photos and ticket files stay on each phone.
 */
import { liveQuery } from 'dexie';
import { initializeApp } from 'firebase/app';
import { indexedDBLocalPersistence, initializeAuth, signInAnonymously, type Auth } from 'firebase/auth';
import {
  collection, deleteDoc, deleteField, doc, getDoc, getDocs, initializeFirestore, memoryLocalCache, onSnapshot, runTransaction, setDoc, updateDoc, writeBatch,
  type DocumentData, type Firestore, type FirestoreError,
} from 'firebase/firestore';
import { db, getMeta, setMeta } from '../db/db';
import { firebaseConfig } from './config';
import { toast } from '../ui/dialogs';
import { merge3, deepEqual } from './merge';
import { inviteLink, joinTrip, localTripId, randomCode, splitTrip, type Sections } from './model';
import {
  allShares, baseKey, clearLive, getShare, putShare, setLive, setReadOnly, shareMetaKeys,
  type JoinRequest, type JoinWait, type Member, type Role, type ShareInfo,
} from './state';

let fs: Firestore;
let auth: Auth;
let uid = '';

const detachers = new Map<string, (() => void)[]>();
let stopJoinWatch: (() => void) | null = null;

export async function start() {
  const app = initializeApp(firebaseConfig!);
  auth = initializeAuth(app, { persistence: indexedDBLocalPersistence });
  fs = initializeFirestore(app, { localCache: memoryLocalCache() });
  await auth.authStateReady();
  // An anonymous account per phone: no email or password. Needs internet the first time.
  if (!auth.currentUser) await signInAnonymously(auth);
  uid = auth.currentUser!.uid;

  for (const [tripId, s] of await allShares()) if (!s.ended) attach(tripId, s);
  const w = await getMeta<JoinWait>('joinWait');
  if (w?.status === 'waiting') watchJoin(w);
  addEventListener('online', () => { for (const id of detachers.keys()) schedule(id, 0); });
}

const shareRef = (shareId: string) => doc(fs, 'shares', shareId);
const sectionRef = (shareId: string, name: string) => doc(fs, 'shares', shareId, 'sections', name);

/* ---------- per-trip helpers ---------- */

/** One sync step at a time per trip. */
const locks = new Map<string, Promise<unknown>>();
function locked<T>(tripId: string, fn: () => Promise<T>): Promise<T> {
  const run = (locks.get(tripId) ?? Promise.resolve()).catch(() => {}).then(fn);
  locks.set(tripId, run);
  return run;
}

const parse = (s: string | undefined) => (s === undefined ? undefined : JSON.parse(s));
const same = (a: string | undefined, b: string | undefined) => a === b || (a !== undefined && b !== undefined && deepEqual(parse(a), parse(b)));
const merged = (base: string | undefined, ours: string, theirs: string) => JSON.stringify(merge3(parse(base), parse(ours), parse(theirs)));

const getBase = async (tripId: string) => (await getMeta<Sections>(baseKey(tripId))) ?? {};
const setBase = (tripId: string, b: Sections) => setMeta(baseKey(tripId), b);

/**
 * Save sections into the trip on this phone. If the trip was edited here
 * since `seen` was read, those edits are merged in rather than lost.
 */
async function writeLocal(tripId: string, next: Sections, seen: Sections | null) {
  await db.transaction('rw', db.trips, async () => {
    const cur = await db.trips.get(tripId);
    const now = cur ? splitTrip(cur) : {};
    const out: Sections = { ...now, ...next };
    if (cur && seen) {
      for (const k of Object.keys(next)) {
        if (seen[k] !== undefined && now[k] !== undefined && !same(now[k], seen[k])) out[k] = merged(seen[k], now[k], next[k]);
      }
    }
    await db.trips.put(joinTrip(tripId, out, cur));
  });
}

/* ---------- connecting a trip ---------- */

function attach(tripId: string, s: ShareInfo) {
  detach(tripId);
  setReadOnly(tripId, s.role === 'viewer');
  setLive(tripId, { status: navigator.onLine ? 'connecting' : 'offline', myUid: uid });
  let info = s;

  const ended = (e: FirestoreError) => (e.code === 'permission-denied' && info.role !== 'owner' ? end(tripId) : fail(tripId, e));
  const offs: (() => void)[] = [];

  offs.push(onSnapshot(
    shareRef(s.shareId),
    async (snap) => {
      const d = snap.data();
      if (!d) return;
      const members = membersOf(d);
      setLive(tripId, { members, inviteOn: !!d.invite?.on, inviteCode: d.invite?.code ?? '' });
      const role: Role | undefined = d.owner === uid ? 'owner' : d.members?.[uid]?.role;
      const ownerName = members.find((m) => m.role === 'owner')?.name ?? '';
      if (role && (role !== info.role || ownerName !== info.ownerName)) {
        const becameOwner = role === 'owner' && info.role !== 'owner';
        info = { ...info, role, ownerName };
        await putShare(tripId, info);
        setReadOnly(tripId, role === 'viewer');
        if (becameOwner) {
          // Handed over to this phone: listen again as the owner (join requests too).
          const name = (await db.trips.get(tripId))?.name;
          toast(`You’re now the owner of ${name ? `“${name}”` : 'this trip'}.`);
          attach(tripId, info);
          return;
        }
        if (role !== 'viewer') schedule(tripId, 0);
      }
    },
    ended,
  ));

  offs.push(onSnapshot(
    collection(fs, 'shares', s.shareId, 'sections'),
    (snap) => {
      const server: Sections = {};
      snap.forEach((d) => { server[d.id] = String(d.data().json ?? ''); });
      void locked(tripId, () => receive(tripId, info, server)).catch((e) => {
        console.warn('Shared trip could not be read', e);
        setLive(tripId, { status: 'error' });
      });
    },
    ended,
  ));

  if (s.role === 'owner') {
    offs.push(onSnapshot(
      collection(fs, 'shares', s.shareId, 'requests'),
      (snap) => {
        const requests: JoinRequest[] = [];
        snap.forEach((r) => {
          const d = r.data();
          if (d.status === 'waiting') requests.push({ uid: r.id, name: String(d.name ?? ''), at: Number(d.at ?? 0) });
        });
        setLive(tripId, { requests: requests.sort((a, b) => a.at - b.at) });
      },
      (e) => fail(tripId, e),
    ));
  }

  // Every change saved on this phone is sent shortly after.
  const sub = liveQuery(() => db.trips.get(tripId)).subscribe({ next: (t) => { if (t) schedule(tripId); } });
  offs.push(() => sub.unsubscribe());
  detachers.set(tripId, offs);
}

function detach(tripId: string) {
  for (const off of detachers.get(tripId) ?? []) off();
  detachers.delete(tripId);
  clearTimeout(timers.get(tripId));
}

const membersOf = (d: DocumentData): Member[] =>
  Object.entries((d.members ?? {}) as Record<string, { name: string; role: Role; at?: number }>)
    .sort(([, a], [, b]) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : (a.at ?? 0) - (b.at ?? 0)))
    .map(([id, m]) => ({ uid: id, name: m.name, role: m.role }));

/* ---------- receiving ---------- */

async function receive(tripId: string, info: ShareInfo, server: Sections) {
  if (!server.core) return; // the first upload hasn't arrived yet
  const base = await getBase(tripId);
  const trip = await db.trips.get(tripId);
  const local = trip ? splitTrip(trip) : null;
  const next: Sections = {};
  let baseChanged = false;

  for (const [k, theirs] of Object.entries(server)) {
    if (base[k] !== undefined && same(base[k], theirs)) continue;
    // No base yet (first connect, or a trip shared before editing existed):
    // the owner's copy is the reference; anyone else trusts what's online.
    const b = base[k] ?? (info.role === 'owner' ? theirs : local?.[k] ?? theirs);
    const ours = local?.[k];
    const value = ours === undefined || same(ours, b) ? theirs : merged(b, ours, theirs);
    if (ours === undefined || !same(value, ours)) next[k] = value;
    base[k] = theirs;
    baseChanged = true;
  }
  if (Object.keys(next).length) await writeLocal(tripId, next, local);
  if (baseChanged) await setBase(tripId, base);
  if (info.role !== 'viewer') schedule(tripId, 0);
  else setLive(tripId, { status: 'synced' });
}

/* ---------- sending ---------- */

const timers = new Map<string, ReturnType<typeof setTimeout>>();
function schedule(tripId: string, delay = 700) {
  clearTimeout(timers.get(tripId));
  timers.set(tripId, setTimeout(() => {
    void locked(tripId, () => send(tripId)).catch((e) => {
      fail(tripId, e);
      // Try again later; going back online also retries.
      timers.set(tripId, setTimeout(() => schedule(tripId, 0), 20_000));
    });
  }, delay));
}

async function send(tripId: string) {
  const s = await getShare(tripId);
  if (!s || s.ended || s.role === 'viewer') return;
  const trip = await db.trips.get(tripId);
  if (!trip) return;
  const local = splitTrip(trip);
  const base = await getBase(tripId);
  const changed = Object.keys(local).filter((k) => !same(local[k], base[k]));
  if (!changed.length) {
    setLive(tripId, { status: 'synced' });
    return;
  }
  if (!navigator.onLine) {
    setLive(tripId, { status: 'offline' });
    return;
  }
  setLive(tripId, { status: 'sending' });

  const result = await runTransaction(fs, async (tx) => {
    const snaps = await Promise.all(changed.map((k) => tx.get(sectionRef(s.shareId, k))));
    const out: Sections = {};
    changed.forEach((k, i) => {
      const theirs = snaps[i].exists() ? String(snaps[i].data()!.json ?? '') : undefined;
      const b = base[k] ?? theirs;
      // Someone else saved since we last looked: merge their changes in first.
      out[k] = theirs !== undefined && b !== undefined && !same(theirs, b) ? merged(b, local[k], theirs) : local[k];
    });
    for (const k of changed) tx.set(sectionRef(s.shareId, k), { json: out[k], at: Date.now(), by: uid });
    return out;
  });

  await setBase(tripId, { ...(await getBase(tripId)), ...result });
  const caughtUp: Sections = {};
  for (const k of changed) if (!same(result[k], local[k])) caughtUp[k] = result[k];
  if (Object.keys(caughtUp).length) await writeLocal(tripId, caughtUp, local);
  setLive(tripId, { status: 'synced' });
}

/** Someone removed this phone, or sharing stopped: keep the copy as our own. */
/** Trips this phone is leaving right now: losing access is expected, not news. */
const leaving = new Set<string>();

async function end(tripId: string) {
  if (leaving.has(tripId)) return;
  detach(tripId);
  const s = await getShare(tripId);
  if (!s || s.ended) return;
  await putShare(tripId, { ...s, ended: true });
  setReadOnly(tripId, false);
  setLive(tripId, { status: 'ended' });
  const name = (await db.trips.get(tripId))?.name;
  toast(`${name ? `“${name}”` : 'A trip'} is no longer shared with you. Your copy stays on this phone.`);
}

function fail(tripId: string, e: unknown) {
  console.warn('Sharing problem', e);
  setLive(tripId, { status: navigator.onLine ? 'error' : 'offline' });
}

/* ---------- owner actions ---------- */

/** Put a trip online. */
export async function shareTrip(tripId: string, myName: string): Promise<void> {
  const shareId = randomCode(20);
  await setDoc(shareRef(shareId), {
    owner: uid,
    members: { [uid]: { name: myName, role: 'owner', at: Date.now() } },
    invite: { code: randomCode(24), on: true },
    createdAt: Date.now(),
  });
  const info: ShareInfo = { shareId, role: 'owner', ownerName: myName };
  await setBase(tripId, {});
  await putShare(tripId, info);
  attach(tripId, info);
  await locked(tripId, () => send(tripId));
}

export function linkFor(shareId: string, code: string) {
  return inviteLink(location.href, shareId, code);
}

export async function setInviteOn(shareId: string, on: boolean) {
  await updateDoc(shareRef(shareId), { 'invite.on': on });
}

/** A fresh link: the old one stops working. */
export async function newInviteCode(shareId: string) {
  await updateDoc(shareRef(shareId), { 'invite.code': randomCode(24) });
}

export async function approve(shareId: string, r: JoinRequest) {
  const b = writeBatch(fs);
  b.update(shareRef(shareId), { [`members.${r.uid}`]: { name: r.name.slice(0, 40), role: 'editor', at: Date.now() } });
  b.update(doc(fs, 'shares', shareId, 'requests', r.uid), { status: 'approved' });
  await b.commit();
}

export async function decline(shareId: string, r: JoinRequest) {
  await updateDoc(doc(fs, 'shares', shareId, 'requests', r.uid), { status: 'declined' });
}

/** Let a member edit, or make them view-only. */
export async function setRole(shareId: string, memberUid: string, role: 'editor' | 'viewer') {
  await updateDoc(shareRef(shareId), { [`members.${memberUid}.role`]: role });
}

/**
 * Take someone out of the trip. Their phone notices within seconds and keeps
 * the copy it has as their own. Their old request is cleared too, so the
 * invite link makes them ask (and you approve) all over again.
 */
export async function removeMember(shareId: string, memberUid: string) {
  if (memberUid === uid) throw new Error('The owner can’t remove themselves');
  const b = writeBatch(fs);
  b.update(shareRef(shareId), { [`members.${memberUid}`]: deleteField() });
  b.delete(doc(fs, 'shares', shareId, 'requests', memberUid));
  await b.commit();
}

/**
 * Make another member the owner. You stay in the trip and can still edit;
 * they get the invite link, approvals and Stop sharing. Anyone still waiting
 * to join is answered by the new owner.
 */
export async function handOver(tripId: string, toUid: string) {
  const s = await getShare(tripId);
  if (!s || s.role !== 'owner' || s.ended || toUid === uid) return;
  await updateDoc(shareRef(s.shareId), {
    owner: toUid,
    [`members.${toUid}.role`]: 'owner',
    [`members.${uid}.role`]: 'editor',
  });
  // Listen again as a member: the owner-only listeners (requests) must go.
  const info: ShareInfo = { ...s, role: 'editor' };
  await putShare(tripId, info);
  attach(tripId, info);
}

/** Leave a trip someone else shared. The copy on this phone becomes your own. */
export async function leave(tripId: string) {
  const s = await getShare(tripId);
  if (!s || s.role === 'owner') return;
  if (!s.ended) {
    // Online first: if this fails, the trip stays shared and syncing.
    leaving.add(tripId);
    try {
      await updateDoc(shareRef(s.shareId), { [`members.${uid}`]: deleteField() });
      detach(tripId);
    } finally {
      leaving.delete(tripId);
    }
    await deleteDoc(doc(fs, 'shares', s.shareId, 'requests', uid)).catch(() => {});
  }
  detach(tripId);
  await db.meta.bulkDelete(shareMetaKeys(tripId));
  setReadOnly(tripId, false);
  clearLive(tripId);
}

/** Delete the online copy. Everyone else keeps theirs as a private copy. */
export async function stopSharing(tripId: string) {
  const s = await getShare(tripId);
  if (!s) return;
  detach(tripId);
  if (s.role === 'owner' && !s.ended) {
    const b = writeBatch(fs);
    for (const sub of ['sections', 'requests']) {
      const all = await getDocs(collection(fs, 'shares', s.shareId, sub));
      all.forEach((d) => b.delete(d.ref));
    }
    b.delete(shareRef(s.shareId));
    await b.commit();
  }
  await db.meta.bulkDelete(shareMetaKeys(tripId));
  setReadOnly(tripId, false);
  clearLive(tripId);
}

/** This phone no longer has the trip: stop listening. */
export async function forget(tripId: string) {
  detach(tripId);
  await db.meta.bulkDelete(shareMetaKeys(tripId));
  setReadOnly(tripId, false);
  clearLive(tripId);
}

/** Send now (after importing changes into a shared trip). */
export function syncNow(tripId: string) {
  schedule(tripId, 0);
}

/* ---------- joining ---------- */

export class JoinError extends Error {}

/** Ask the owner to let this phone in. */
export async function requestJoin(shareId: string, code: string, name: string) {
  const mine = (await allShares()).find(([, s]) => s.shareId === shareId && !s.ended);
  if (mine) return; // already here
  const ref = doc(fs, 'shares', shareId, 'requests', uid);
  const old = await getDoc(ref).catch(() => null);
  if (old?.exists() && old.data().status === 'approved') {
    // Still a member (e.g. this phone lost the trip): rejoin straight away.
    const stillIn = await getDoc(shareRef(shareId)).then(() => true, () => false);
    if (stillIn) {
      await finishJoin(shareId);
      return;
    }
  }
  try {
    if (old?.exists()) await deleteDoc(ref);
    await setDoc(ref, { name: name.slice(0, 40), code, status: 'waiting', at: Date.now() });
  } catch (e) {
    if ((e as FirestoreError).code === 'permission-denied')
      throw new JoinError('This invite link isn’t working. It may have been turned off or replaced: ask for a new one.');
    throw e;
  }
  const w: JoinWait = { shareId, code, name, status: 'waiting' };
  await setMeta('joinWait', w);
  watchJoin(w);
}

function watchJoin(w: JoinWait) {
  stopJoinWatch?.();
  stopJoinWatch = onSnapshot(
    doc(fs, 'shares', w.shareId, 'requests', uid),
    async (snap) => {
      const st = snap.data()?.status;
      if (st === 'approved') {
        stopJoinWatch?.();
        stopJoinWatch = null;
        await finishJoin(w.shareId);
      } else if (st === 'declined' || !snap.exists()) {
        stopJoinWatch?.();
        stopJoinWatch = null;
        await setMeta('joinWait', { ...w, status: 'declined' });
      }
    },
    async () => setMeta('joinWait', { ...w, status: 'error' }),
  );
}

async function finishJoin(shareId: string) {
  const tripId = localTripId(shareId);
  // The real role arrives with the trip; until then assume editing is allowed.
  const info: ShareInfo = { shareId, role: 'editor', ownerName: '' };
  await setBase(tripId, {});
  await putShare(tripId, info);
  await db.meta.delete('joinWait');
  attach(tripId, info);
}

export async function cancelJoin() {
  stopJoinWatch?.();
  stopJoinWatch = null;
  const w = await getMeta<JoinWait>('joinWait');
  await db.meta.delete('joinWait');
  if (w) await deleteDoc(doc(fs, 'shares', w.shareId, 'requests', uid)).catch(() => {});
}
