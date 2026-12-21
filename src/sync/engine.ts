/**
 * Live sharing through Firebase. Loaded only when a trip is shared or joined.
 *
 * Stage 7a: the owner's phone sends its changes; members' phones receive
 * them live and are view-only. Photos and ticket files stay on each phone.
 */
import { liveQuery } from 'dexie';
import { initializeApp } from 'firebase/app';
import { indexedDBLocalPersistence, initializeAuth, signInAnonymously, type Auth } from 'firebase/auth';
import {
  collection, deleteDoc, doc, getDoc, getDocs, initializeFirestore, memoryLocalCache, onSnapshot, setDoc, updateDoc, writeBatch,
  type DocumentData, type Firestore, type FirestoreError,
} from 'firebase/firestore';
import { db, getMeta, setMeta } from '../db/db';
import { firebaseConfig } from './config';
import { changedSections, hash, inviteLink, joinTrip, keepOwnFiles, localTripId, randomCode, splitTrip, type Sections } from './model';
import {
  allShares, clearLive, getShare, putShare, sentKey, setLive, setReadOnly, shareKey,
  type JoinRequest, type JoinWait, type Member, type ShareInfo,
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
  addEventListener('online', () => { for (const id of detachers.keys()) nudge(id); });
}

const shareRef = (shareId: string) => doc(fs, 'shares', shareId);

function attach(tripId: string, s: ShareInfo) {
  detach(tripId);
  setLive(tripId, { status: navigator.onLine ? 'connecting' : 'offline', myUid: uid });
  detachers.set(tripId, s.role === 'owner' ? attachOwner(tripId, s) : attachViewer(tripId, s));
}

function detach(tripId: string) {
  for (const off of detachers.get(tripId) ?? []) off();
  detachers.delete(tripId);
}

const membersOf = (d: DocumentData): Member[] =>
  Object.entries((d.members ?? {}) as Record<string, { name: string; role: Member['role']; at?: number }>)
    .sort(([, a], [, b]) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : (a.at ?? 0) - (b.at ?? 0)))
    .map(([id, m]) => ({ uid: id, name: m.name, role: m.role }));

/* ---------- owner: send changes, see who wants to join ---------- */

function attachOwner(tripId: string, s: ShareInfo): (() => void)[] {
  const offShare = onSnapshot(
    shareRef(s.shareId),
    (snap) => {
      const d = snap.data();
      if (d) setLive(tripId, { members: membersOf(d), inviteOn: !!d.invite?.on, inviteCode: d.invite?.code ?? '' });
    },
    (e) => fail(tripId, e),
  );
  const offRequests = onSnapshot(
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
  );
  // Every change saved on this phone is sent shortly after.
  const sub = liveQuery(() => db.trips.get(tripId)).subscribe({ next: (t) => { if (t) schedule(tripId, s.shareId); } });
  return [offShare, offRequests, () => sub.unsubscribe()];
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
function schedule(tripId: string, shareId: string) {
  clearTimeout(timers.get(tripId));
  timers.set(tripId, setTimeout(() => push(tripId, shareId), 700));
}

async function nudge(tripId: string) {
  const s = await getShare(tripId);
  if (s?.role === 'owner' && !s.ended) schedule(tripId, s.shareId);
}

const pushing = new Set<string>();
const again = new Set<string>();

async function push(tripId: string, shareId: string): Promise<void> {
  if (pushing.has(tripId)) {
    again.add(tripId);
    return;
  }
  pushing.add(tripId);
  try {
    const trip = await db.trips.get(tripId);
    if (!trip) return;
    const secs = splitTrip(trip);
    const sent = (await getMeta<Record<string, string>>(sentKey(tripId))) ?? {};
    const changed = changedSections(secs, sent);
    if (!changed.length) {
      setLive(tripId, { status: 'synced' });
      return;
    }
    setLive(tripId, { status: navigator.onLine ? 'sending' : 'offline' });
    const batch = writeBatch(fs);
    for (const k of changed) batch.set(doc(fs, 'shares', shareId, 'sections', k), { json: secs[k], at: Date.now() });
    // Resolves once the server has it: waits while offline.
    await batch.commit();
    const next = { ...sent };
    for (const k of changed) next[k] = hash(secs[k]);
    await setMeta(sentKey(tripId), next);
    setLive(tripId, { status: 'synced' });
  } catch (e) {
    fail(tripId, e as FirestoreError);
  } finally {
    pushing.delete(tripId);
    if (again.delete(tripId)) void push(tripId, shareId);
  }
}

/* ---------- member: receive changes ---------- */

function attachViewer(tripId: string, s: ShareInfo): (() => void)[] {
  const ended = (e: FirestoreError) => (e.code === 'permission-denied' ? end(tripId) : fail(tripId, e));
  const offShare = onSnapshot(
    shareRef(s.shareId),
    async (snap) => {
      const d = snap.data();
      if (!d) return;
      const members = membersOf(d);
      setLive(tripId, { members });
      const ownerName = members.find((m) => m.role === 'owner')?.name ?? '';
      if (ownerName && ownerName !== s.ownerName) {
        s = { ...s, ownerName };
        await putShare(tripId, s);
      }
    },
    ended,
  );
  const offSections = onSnapshot(
    collection(fs, 'shares', s.shareId, 'sections'),
    async (snap) => {
      const secs: Sections = {};
      snap.forEach((d) => { secs[d.id] = String(d.data().json ?? ''); });
      if (!secs.core) return; // the owner's first upload hasn't arrived yet
      try {
        await applyRemote(tripId, secs);
        setLive(tripId, { status: 'synced' });
      } catch (e) {
        console.warn('Shared trip could not be read', e);
        setLive(tripId, { status: 'error' });
      }
    },
    ended,
  );
  return [offShare, offSections];
}

async function applyRemote(tripId: string, secs: Sections) {
  const prev = await db.trips.get(tripId);
  const have = new Set((await db.attachments.where('tripId').equals(tripId).primaryKeys()) as string[]);
  await db.trips.put(keepOwnFiles(joinTrip(tripId, secs, prev), have));
}

/** The owner stopped sharing or removed us: keep the copy as our own. */
async function end(tripId: string) {
  detach(tripId);
  const s = await getShare(tripId);
  if (s) await putShare(tripId, { ...s, ended: true });
  setReadOnly(tripId, false);
  setLive(tripId, { status: 'ended' });
}

function fail(tripId: string, e: unknown) {
  console.warn('Sharing problem', e);
  setLive(tripId, { status: navigator.onLine ? 'error' : 'offline' });
}

/* ---------- owner actions ---------- */

/** Put a trip online and return its invite link. */
export async function shareTrip(tripId: string, myName: string): Promise<void> {
  const shareId = randomCode(20);
  await setDoc(shareRef(shareId), {
    owner: uid,
    members: { [uid]: { name: myName, role: 'owner', at: Date.now() } },
    invite: { code: randomCode(24), on: true },
    createdAt: Date.now(),
  });
  const info: ShareInfo = { shareId, role: 'owner', ownerName: myName };
  await setMeta(sentKey(tripId), {});
  await putShare(tripId, info);
  attach(tripId, info);
  await push(tripId, shareId);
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
  b.update(shareRef(shareId), { [`members.${r.uid}`]: { name: r.name.slice(0, 40), role: 'viewer', at: Date.now() } });
  b.update(doc(fs, 'shares', shareId, 'requests', r.uid), { status: 'approved' });
  await b.commit();
}

export async function decline(shareId: string, r: JoinRequest) {
  await updateDoc(doc(fs, 'shares', shareId, 'requests', r.uid), { status: 'declined' });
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
  await db.meta.bulkDelete([shareKey(tripId), sentKey(tripId)]);
  setReadOnly(tripId, false);
  clearLive(tripId);
}

/** This phone no longer has the trip: stop listening (members stay listed until 7c). */
export async function forget(tripId: string) {
  detach(tripId);
  await db.meta.bulkDelete([shareKey(tripId), sentKey(tripId)]);
  setReadOnly(tripId, false);
  clearLive(tripId);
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
    await finishJoin(shareId);
    return;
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
  const info: ShareInfo = { shareId, role: 'viewer', ownerName: '' };
  await putShare(tripId, info);
  await db.meta.delete('joinWait');
  setReadOnly(tripId, true);
  attach(tripId, info);
}

export async function cancelJoin() {
  stopJoinWatch?.();
  stopJoinWatch = null;
  const w = await getMeta<JoinWait>('joinWait');
  await db.meta.delete('joinWait');
  if (w) await deleteDoc(doc(fs, 'shares', w.shareId, 'requests', uid)).catch(() => {});
}
