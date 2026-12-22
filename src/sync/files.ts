/**
 * Shared ticket files (milestone 7d): pure helpers, no Firebase here.
 *
 * A booking's ticket file can be shared with the other members of a shared
 * trip. It is encrypted on the phone with the trip's key (AES-GCM), and the
 * locked bytes are cut into parts small enough for a Firestore document:
 *
 *   shares/{id}/secret/key               the trip's key, members only
 *   shares/{id}/files/{attachmentId}     locked name and type, size, part count
 *   shares/{id}/files/{id}/parts/{0..7}  the locked file, in parts
 *
 * Which files are shared lives only there, not in the trip data, so an older
 * version of the app can't undo it while merging.
 */

/** Largest file that can be shared, after photos are shrunk. */
export const FILE_LIMIT = 5_000_000;
/** All shared files of one trip together. */
export const TRIP_LIMIT = 50_000_000;
/** Bytes per Firestore part (a document holds at most about 1 MB). */
export const PART_SIZE = 700_000;
/** Photos above this are shrunk before sharing. */
export const SHRINK_ABOVE = 1_500_000;

export const MAX_PARTS = Math.ceil((FILE_LIMIT + 28) / PART_SIZE);

/* ---------- base64 for the key ---------- */

export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
export function fromB64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/* ---------- locking and unlocking ---------- */

/** A new random trip key (256-bit), as base64 text. */
export function newKeyText(): string {
  return toB64(crypto.getRandomValues(new Uint8Array(32)));
}

export async function importKey(text: string): Promise<CryptoKey> {
  const raw = fromB64(text);
  if (raw.length !== 32) throw new Error('Bad trip key');
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Lock bytes: a fresh 12-byte nonce followed by the locked bytes. */
export async function lock(key: CryptoKey, plain: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain as BufferSource));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

/** Unlock bytes made by lock(). Throws if the key is wrong or anything was changed. */
export async function unlock(key: CryptoKey, sealed: Uint8Array): Promise<Uint8Array> {
  if (sealed.length < 28) throw new Error('Damaged file');
  const iv = sealed.slice(0, 12);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, sealed.slice(12) as BufferSource));
}

export interface FileMeta { name: string; type: string }

export async function lockMeta(key: CryptoKey, meta: FileMeta): Promise<Uint8Array> {
  return lock(key, new TextEncoder().encode(JSON.stringify({ name: meta.name.slice(0, 80), type: meta.type.slice(0, 80) })));
}

export async function unlockMeta(key: CryptoKey, sealed: Uint8Array): Promise<FileMeta> {
  const m = JSON.parse(new TextDecoder().decode(await unlock(key, sealed)));
  return { name: String(m?.name || 'ticket').slice(0, 80), type: String(m?.type || 'application/octet-stream').slice(0, 80) };
}

/* ---------- parts ---------- */

export function splitParts(bytes: Uint8Array, size = PART_SIZE): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.slice(i, i + size));
  return out.length ? out : [new Uint8Array(0)];
}

export function joinParts(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/* ---------- limits ---------- */

/** Why a file can't be shared, or '' if it can. `others` = bytes already shared in this trip. */
export function shareProblem(size: number, others: number): string {
  if (size > FILE_LIMIT) return 'Too big to share (over 5 MB). It stays on this phone.';
  if (others + size > TRIP_LIMIT) return 'This trip already shares 50 MB of files, the most it can.';
  return '';
}

/** Only images that are large and not GIF/SVG are shrunk; tickets stay sharp enough for QR codes. */
export const shouldShrink = (type: string, size: number) =>
  type.startsWith('image/') && type !== 'image/gif' && type !== 'image/svg+xml' && size > SHRINK_ABOVE;
