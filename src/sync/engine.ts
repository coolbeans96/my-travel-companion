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
 * and are sent when it's back online. Photos and receipts stay on each phone;
 * booking ticket files can be shared one by one (see "shared ticket files").
 */
import { liveQuery } from 'dexie';
import { initializeApp } from 'firebase/app';
import { indexedDBLocalPersistence, initializeAuth, signInAnonymously, type Auth } from 'firebase/auth';
import {
  Bytes, collection, deleteDoc, deleteField, doc, getDoc, getDocs, initializeFirestore, memoryLocalCache, onSnapshot, runTransaction, setDoc, updateDoc, writeBatch,
  type DocumentData, type DocumentReference, type Firestore, type FirestoreError,
} from 'firebase/firestore';
import { db, getMeta, setMeta } from '../db/db';
import { firebaseConfig } from './config';
import { toast } from '../ui/dialogs';
import { resizeImage } from '../ui/image';
import { merge3, deepEqual } from './merge';
import { RECHECK_DELAYS, accessVerdict, inviteLink, joinTrip, localTripId, randomCode, splitTrip, type AccessCheck, type Sections } from './model';
import {
  MAX_PARTS, importKey, joinParts, lock, lockMeta, newKeyText, shareProblem, shouldShrink, splitParts, unlock, unlockMeta,
} from './files';
import {
  allShares, baseKey, clearLive, filesOutKey, getLive, getShare, putShare, setLive, setReadOnly, shareMetaKeys,
  type JoinRequest, type JoinWait, type Member, type Role, type ShareInfo, type SharedFile,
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
  addEventListener('online', () => {
    for (const id of detachers.keys()) {
      schedule(id, 0);
      syncFiles(id);
    }
  });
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

  const ended = (e: FirestoreError) => (e.code === 'permission-denied' && info.role !== 'owner' ? recheck(tripId, s.shareId) : fail(tripId, e));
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

  offs.push(onSnapshot(
    collection(fs, 'shares', s.shareId, 'files'),
    (snap) => {
      const files: Record<string, SharedFile> = {};
      snap.forEach((d) => {
        const x = d.data();
        files[d.id] = { by: String(x.by ?? ''), size: Number(x.size ?? 0), parts: Number(x.parts ?? 0) };
      });
      setLive(tripId, { files });
      syncFiles(tripId);
    },
    // Rules not yet updated in the console, or this phone was removed (handled above).
    (e) => console.warn('Shared files could not be read', e),
  ));
  void getMeta<Record<string, 'up' | 'del'>>(filesOutKey(tripId)).then((out) => setLive(tripId, { filesOut: out ?? {} }));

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
  if (Object.keys(next).length) {
    await writeLocal(tripId, next, local);
    // A booking may have arrived with a file that is shared online.
    syncFiles(tripId);
  }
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
      // Never seen online by this phone (just joined, perhaps with an old copy
      // still here): only the owner's version may replace what's there.
      if (theirs !== undefined && base[k] === undefined && s.role !== 'owner') {
        out[k] = theirs;
        return;
      }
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

/** Trips this phone is leaving right now: losing access is expected, not news. */
const leaving = new Set<string>();

/** Trips whose access is being checked again after a refusal. */
const rechecking = new Set<string>();
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

/**
 * The trip refused this phone. That may mean it was removed, or just a hiccup
 * (for example while new rules are being published). Ask again a few times
 * before deciding; only two refusals in a row end the share.
 */
async function recheck(tripId: string, shareId: string) {
  if (rechecking.has(tripId) || leaving.has(tripId)) return;
  rechecking.add(tripId);
  detach(tripId);
  setLive(tripId, { status: 'connecting' });
  const checks: AccessCheck[] = [];
  try {
    for (const delay of RECHECK_DELAYS) {
      await sleep(delay);
      const s = await getShare(tripId);
      // Left, stopped or forgotten in the meantime.
      if (!s || s.ended || s.shareId !== shareId || leaving.has(tripId)) return;
      checks.push(await getDoc(shareRef(shareId)).then(
        (d) => (d.data()?.members?.[uid] ? 'member' : 'denied'),
        (e: FirestoreError) => (e.code === 'permission-denied' ? 'denied' : 'error'),
      ));
      const v = accessVerdict(checks);
      if (v === 'end') return void (await end(tripId));
      if (v === 'stay') return void attach(tripId, s);
    }
    // No clear answer (offline?): listen again; a refusal starts this over.
    const s = await getShare(tripId);
    if (s && !s.ended) attach(tripId, s);
  } finally {
    rechecking.delete(tripId);
  }
}

/** Someone removed this phone, or sharing stopped: keep the copy as our own. */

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

/* ---------- shared ticket files ---------- */

const fileRef = (shareId: string, id: string) => doc(fs, 'shares', shareId, 'files', id);
const partRef = (shareId: string, id: string, n: number) => doc(fs, 'shares', shareId, 'files', id, 'parts', String(n));
const secretRef = (shareId: string) => doc(fs, 'shares', shareId, 'secret', 'key');

/** A reason a file can't be shared that trying again won't fix. */
class FileProblem extends Error {}

type Out = Record<string, 'up' | 'del'>;
const getOut = async (tripId: string) => (await getMeta<Out>(filesOutKey(tripId))) ?? {};
async function setOut(tripId: string, out: Out) {
  await setMeta(filesOutKey(tripId), out);
  setLive(tripId, { filesOut: { ...out } });
}
function setNote(tripId: string, id: string, note: string) {
  const notes = { ...getLive(tripId).fileNotes };
  if (note) notes[id] = note;
  else delete notes[id];
  setLive(tripId, { fileNotes: notes });
}

const keys = new Map<string, CryptoKey>();
/** The trip's key. The first phone to share a file makes it. */
async function tripKey(shareId: string, create: boolean): Promise<CryptoKey> {
  const known = keys.get(shareId);
  if (known) return known;
  let text: string | undefined;
  const snap = await getDoc(secretRef(shareId));
  if (snap.exists()) text = String(snap.data().key ?? '');
  else if (create) {
    text = await runTransaction(fs, async (tx) => {
      const s = await tx.get(secretRef(shareId));
      if (s.exists()) return String(s.data()!.key ?? '');
      const k = newKeyText();
      tx.set(secretRef(shareId), { key: k });
      return k;
    });
  }
  if (!text) throw new Error('This trip has no key for shared files yet');
  const key = await importKey(text);
  keys.set(shareId, key);
  return key;
}

/** Share a booking's ticket file with the group. Sent now, or when back online. */
export async function shareFile(tripId: string, id: string) {
  const s = await getShare(tripId);
  if (!s || s.ended || s.role === 'viewer') return;
  setNote(tripId, id, '');
  await setOut(tripId, { ...(await getOut(tripId)), [id]: 'up' });
  syncFiles(tripId);
}

/** Take a shared file offline. Phones that already have it keep their copy. */
export async function unshareFile(tripId: string, id: string) {
  const s = await getShare(tripId);
  if (!s || s.ended || s.role === 'viewer') return;
  setNote(tripId, id, '');
  await setOut(tripId, { ...(await getOut(tripId)), [id]: 'del' });
  syncFiles(tripId);
}

const filesRunning = new Set<string>();
const filesAgain = new Set<string>();
const filesRetry = new Map<string, ReturnType<typeof setTimeout>>();

/** Send waiting files, take down removed ones, fetch new ones. One run at a time per trip. */
function syncFiles(tripId: string) {
  if (filesRunning.has(tripId)) {
    filesAgain.add(tripId);
    return;
  }
  filesRunning.add(tripId);
  clearTimeout(filesRetry.get(tripId));
  void runFiles(tripId)
    .then((failed) => {
      // Try again later; going back online also retries.
      if (failed) filesRetry.set(tripId, setTimeout(() => syncFiles(tripId), 30_000));
    })
    .finally(() => {
      filesRunning.delete(tripId);
      if (filesAgain.delete(tripId)) syncFiles(tripId);
    });
}

async function runFiles(tripId: string): Promise<boolean> {
  const s = await getShare(tripId);
  if (!s || s.ended || !detachers.has(tripId) || !navigator.onLine) return false;
  let failed = false;

  const out = await getOut(tripId);
  for (const [id, op] of Object.entries(out)) {
    try {
      if (op === 'up' && s.role !== 'viewer') await upload(tripId, s.shareId, id);
      else if (op === 'del' && s.role !== 'viewer') await takeDown(s.shareId, id);
      const now = await getOut(tripId);
      // Unless the choice changed while this was running.
      if (now[id] === op) {
        delete now[id];
        await setOut(tripId, now);
      }
    } catch (e) {
      if (e instanceof FileProblem) {
        setNote(tripId, id, e.message);
        const now = await getOut(tripId);
        delete now[id];
        await setOut(tripId, now);
      } else {
        console.warn('Shared file could not be sent', e);
        setNote(tripId, id, op === 'up' ? 'Not sent yet: will try again.' : 'Not removed yet: will try again.');
        failed = true;
      }
    }
  }

  // Fetch files shared by others that a booking here refers to.
  const trip = await db.trips.get(tripId);
  if (!trip) return failed;
  const wanted = new Set(trip.bookings.flatMap((b) => b.attachmentIds));
  const pending = await getOut(tripId);
  for (const [id, f] of Object.entries(getLive(tripId).files)) {
    if (!wanted.has(id) || pending[id] === 'del' || (await db.attachments.get(id))) continue;
    setLive(tripId, { filesDown: [...getLive(tripId).filesDown, id] });
    try {
      await download(tripId, s.shareId, id, f);
      setNote(tripId, id, '');
    } catch (e) {
      console.warn('Shared file could not be downloaded', e);
      setNote(tripId, id, 'Couldn’t download yet: will try again.');
      failed = true;
    } finally {
      setLive(tripId, { filesDown: getLive(tripId).filesDown.filter((x) => x !== id) });
    }
  }
  return failed;
}

async function upload(tripId: string, shareId: string, id: string) {
  const a = await db.attachments.get(id);
  if (!a) return; // removed from this phone meanwhile
  const blob = shouldShrink(a.type, a.size) ? await resizeImage(a.blob, 2400, 0.9) : a.blob;
  const live = getLive(tripId);
  const others = Object.entries(live.files).reduce((n, [fid, f]) => (fid === id ? n : n + f.size), 0);
  const problem = shareProblem(blob.size, others);
  if (problem) throw new FileProblem(problem);

  const key = await tripKey(shareId, true);
  const parts = splitParts(await lock(key, new Uint8Array(await blob.arrayBuffer())));
  if (parts.length > MAX_PARTS) throw new FileProblem('Too big to share (over 5 MB). It stays on this phone.');
  for (let n = 0; n < parts.length; n++) await setDoc(partRef(shareId, id, n), { b: Bytes.fromUint8Array(parts[n]) });
  // The file's entry goes last, so others only see it once every part is there.
  await setDoc(fileRef(shareId, id), {
    meta: Bytes.fromUint8Array(await lockMeta(key, { name: a.name, type: blob.type || a.type })),
    parts: parts.length,
    size: blob.size,
    by: uid,
    at: Date.now(),
  });
}

async function takeDown(shareId: string, id: string) {
  const snap = await getDoc(fileRef(shareId, id));
  const n = snap.exists() ? Math.min(MAX_PARTS, Number(snap.data().parts) || MAX_PARTS) : MAX_PARTS;
  if (snap.exists()) await deleteDoc(fileRef(shareId, id));
  await deleteRefs(Array.from({ length: n }, (_, i) => partRef(shareId, id, i)));
}

async function download(tripId: string, shareId: string, id: string, f: SharedFile) {
  const key = await tripKey(shareId, false);
  const snap = await getDoc(fileRef(shareId, id));
  if (!snap.exists()) return; // taken down meanwhile
  const d = snap.data();
  const count = Math.min(MAX_PARTS, Number(d.parts) || f.parts);
  const parts = await Promise.all(
    Array.from({ length: count }, async (_, n) => {
      const p = await getDoc(partRef(shareId, id, n));
      const b = p.data()?.b;
      if (!(b instanceof Bytes)) throw new Error('A part of the file is missing');
      return b.toUint8Array();
    }),
  );
  const plain = await unlock(key, joinParts(parts));
  const meta = await unlockMeta(key, (d.meta as Bytes).toUint8Array());
  await db.transaction('rw', db.attachments, async () => {
    if (await db.attachments.get(id)) return;
    await db.attachments.put({
      id, tripId, name: meta.name, type: meta.type, size: plain.length,
      blob: new Blob([plain as BlobPart], { type: meta.type }), createdAt: Date.now(),
    });
  });
}

/** Delete documents in batches (Firestore allows 500 per batch). */
async function deleteRefs(refs: DocumentReference[]) {
  for (let i = 0; i < refs.length; i += 400) {
    const b = writeBatch(fs);
    for (const r of refs.slice(i, i + 400)) b.delete(r);
    await b.commit();
  }
}

/** Every shared file and the key (when the owner stops sharing the trip). */
async function deleteAllFiles(shareId: string) {
  const all = await getDocs(collection(fs, 'shares', shareId, 'files'));
  const refs: DocumentReference[] = [];
  all.forEach((d) => {
    const n = Math.min(MAX_PARTS, Number(d.data().parts) || MAX_PARTS);
    for (let i = 0; i < n; i++) refs.push(partRef(shareId, d.id, i));
    refs.push(d.ref);
  });
  refs.push(secretRef(shareId));
  await deleteRefs(refs);
  keys.delete(shareId);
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
    // Shared files first, while this phone is still the owner in the rules.
    await deleteAllFiles(s.shareId);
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
