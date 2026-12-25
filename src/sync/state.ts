/**
 * Shared-trip state the rest of the app can use without loading Firebase.
 * The Firebase code (engine.ts) is loaded only once a trip is shared or joined.
 */
import { useEffect, useState } from 'preact/hooks';
import { db, getMeta, setMeta } from '../db/db';
import { sharingAvailable } from './config';
import { toast } from '../ui/dialogs';

export type Role = 'owner' | 'editor' | 'viewer';

/** Stored on this phone under meta key `share:<local trip id>`. */
export interface ShareInfo {
  shareId: string;
  role: Role;
  ownerName: string;
  /** The owner stopped sharing or removed this phone: the copy is now local. */
  ended?: boolean;
}

/** Waiting for the owner to approve, stored under meta key `joinWait`. */
export interface JoinWait {
  shareId: string;
  code: string;
  name: string;
  status: 'waiting' | 'declined' | 'error';
}

export interface Member { uid: string; name: string; role: Role }
export interface JoinRequest { uid: string; name: string; at: number }

export type Status = 'connecting' | 'synced' | 'sending' | 'offline' | 'error' | 'ended';

/** A ticket file shared with the group (see files.ts). */
export interface SharedFile {
  /** Who shared it. */
  by: string;
  size: number;
  parts: number;
}

export interface Live {
  status: Status;
  /** Shared ticket files online, by attachment id. */
  files: Record<string, SharedFile>;
  /** Waiting to be sent ('up') or taken down ('del') from this phone. */
  filesOut: Record<string, 'up' | 'del'>;
  /** Being downloaded to this phone right now. */
  filesDown: string[];
  /** A problem with one file, shown next to it. */
  fileNotes: Record<string, string>;
  members: Member[];
  requests: JoinRequest[];
  inviteOn: boolean;
  inviteCode: string;
  myUid: string;
}

const EMPTY: Live = { status: 'connecting', files: {}, filesOut: {}, filesDown: [], fileNotes: {}, members: [], requests: [], inviteOn: false, inviteCode: '', myUid: '' };

export const shareKey = (tripId: string) => `share:${tripId}`;
/** Stage 7a's record of what was sent; replaced by the base below. */
export const sentKey = (tripId: string) => `shareSent:${tripId}`;
/** The version of each section this phone last agreed with online. */
export const baseKey = (tripId: string) => `shareBase:${tripId}`;
/** Snapshots taken when a shared trip is exported, for merging the file back in. */
export const snapKey = (tripId: string) => `exportSnap:${tripId}`;
/** Ticket files waiting to be shared or taken down (attachment id -> 'up' | 'del'). */
export const filesOutKey = (tripId: string) => `shareFilesOut:${tripId}`;
export const shareMetaKeys = (tripId: string) => [shareKey(tripId), sentKey(tripId), baseKey(tripId), snapKey(tripId), filesOutKey(tripId)];

/* ---------- live status, per trip ---------- */

const live = new Map<string, Live>();
const listeners = new Set<() => void>();

export function setLive(tripId: string, patch: Partial<Live>) {
  live.set(tripId, { ...(live.get(tripId) ?? EMPTY), ...patch });
  for (const l of listeners) l();
}
export const getLive = (tripId: string): Live => live.get(tripId) ?? EMPTY;
export function clearLive(tripId: string) {
  live.delete(tripId);
  for (const l of listeners) l();
}

export function useLiveShare(tripId: string): Live {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    // A change that landed between the first render and now would otherwise be missed.
    l();
    return () => void listeners.delete(l);
  }, []);
  return getLive(tripId);
}

/* ---------- view-only trips ---------- */

const readOnly = new Set<string>();
export const isReadOnly = (tripId: string) => readOnly.has(tripId);
export function setReadOnly(tripId: string, on: boolean) {
  if (on) readOnly.add(tripId);
  else readOnly.delete(tripId);
}

export class ReadOnlyError extends Error {
  constructor() {
    super('This shared trip is view-only for you.');
    this.name = 'ReadOnlyError';
  }
}

/** The phone refused to save, usually because its storage is full. */
export class SaveError extends Error {
  constructor(cause: unknown) {
    super('Not saved. Close the app, open it and try again. Your phone may be out of space.', { cause });
    this.name = 'SaveError';
  }
}

/* ---------- startup and loading the engine ---------- */

type Engine = typeof import('./engine');
let enginePromise: Promise<Engine> | null = null;

/** Load Firebase and start syncing. Safe to call many times. */
export function engine(): Promise<Engine> {
  if (!sharingAvailable) return Promise.reject(new Error('Sharing is not set up in this version of the app.'));
  enginePromise ??= import('./engine').then(async (m) => {
    await m.start();
    return m;
  });
  enginePromise.catch(() => { enginePromise = null; });
  return enginePromise;
}

export async function allShares(): Promise<[string, ShareInfo][]> {
  const rows = await db.meta.where('key').startsWith('share:').toArray();
  return rows.map((r) => [r.key.slice('share:'.length), r.value as ShareInfo]);
}

export const getShare = (tripId: string) => getMeta<ShareInfo>(shareKey(tripId));
export const putShare = (tripId: string, info: ShareInfo) => setMeta(shareKey(tripId), info);

/** On app start: mark view-only trips, and connect if anything is shared. */
export async function startSync() {
  addEventListener('unhandledrejection', (e) => {
    if (e.reason instanceof ReadOnlyError) {
      e.preventDefault();
      toast('The trip owner has made this trip view-only for you.');
    }
    // With a button, it stays on screen long enough to read.
    if (e.reason instanceof SaveError) toast(e.reason.message, { label: 'OK', run: () => {} });
  });
  const shares = await allShares();
  for (const [id, s] of shares) setReadOnly(id, s.role === 'viewer' && !s.ended);
  const connect = async () => {
    const waiting = await getMeta<JoinWait>('joinWait');
    const active = (await allShares()).some(([, s]) => !s.ended);
    if (sharingAvailable && (active || waiting?.status === 'waiting')) {
      engine().catch((e) => console.warn('Sharing could not start', e));
    }
  };
  // Signing in needs internet the first time: try again when it's back.
  addEventListener('online', () => void connect());
  await connect();
}

/** Before deleting a trip from this phone. Returns false to keep it. */
export async function beforeRemove(tripId: string): Promise<'stop' | 'leave' | 'forget' | 'none'> {
  const s = await getShare(tripId);
  if (!s) return 'none';
  if (s.ended) return 'forget';
  return s.role === 'owner' ? 'stop' : 'leave';
}

/**
 * Take ticket files offline before they are removed from a booking (or the
 * booking is deleted). Does nothing for files that were never shared.
 */
export async function unshareFiles(tripId: string, ids: string[]) {
  const l = getLive(tripId);
  const shared = ids.filter((id) => l.files[id] || l.filesOut[id]);
  if (!shared.length) return;
  const e = await engine();
  for (const id of shared) await e.unshareFile(tripId, id);
}
