/**
 * Pure helpers for shared trips: no Firebase here, so they are easy to test.
 *
 * A shared trip is stored online in parts ("sections"), each as JSON text.
 * Saving only the parts that changed keeps uploads small (ticking a packing
 * item doesn't resend the whole itinerary).
 */
import type { Trip } from '../model/schema';
import { normalizeTrip } from '../model/validate';

/** Which trip fields live in which section. Everything else goes in "core". */
export const SECTIONS: Record<string, (keyof Trip)[]> = {
  days: ['days', 'planOrder'],
  bookings: ['bookings'],
  places: ['places', 'mapLists', 'areas'],
  shopping: ['shopping'],
  packing: ['packing'],
  expenses: ['expenses', 'rates', 'expenseCategories'],
  phrases: ['phrasebook'],
  confirm: ['toConfirm', 'checklist'],
};
/** Kept on each phone, never shared. */
const LOCAL_ONLY: (keyof Trip)[] = ['id', 'createdAt', 'updatedAt'];

export type Sections = Record<string, string>;

/** Split a trip into section name -> JSON text. */
export function splitTrip(trip: Trip): Sections {
  const out: Sections = {};
  const placed = new Set<string>(LOCAL_ONLY);
  for (const [name, keys] of Object.entries(SECTIONS)) {
    const part: Record<string, unknown> = {};
    for (const k of keys) {
      part[k] = trip[k];
      placed.add(k);
    }
    out[name] = JSON.stringify(part);
  }
  const core: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(trip)) if (!placed.has(k)) core[k] = v;
  out.core = JSON.stringify(core);
  return out;
}

/**
 * Rebuild a trip from its sections, under this phone's own id.
 * Throws (TripFileError) if the result isn't a valid trip.
 */
export function joinTrip(localId: string, sections: Sections, previous?: Trip): Trip {
  const merged: Record<string, unknown> = {};
  for (const json of Object.values(sections)) Object.assign(merged, JSON.parse(json));
  merged.id = localId;
  const trip = normalizeTrip(merged);
  trip.createdAt = previous?.createdAt ?? Date.now();
  trip.updatedAt = Date.now();
  return trip;
}

/*
 * Photos and files stay on each phone, except booking ticket files someone
 * chose to share (see files.ts). Their ids stay in the shared trip (so
 * nobody's references are lost when merging); screens show a file only once
 * this phone has it.
 */

/* ---------- invite links ---------- */

/** The id a joined trip gets on this phone. */
export const localTripId = (shareId: string) => `shared-${shareId}`;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** A random, unguessable code (about 140 bits). */
export function randomCode(length = 24): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  // 256 % 56 = 32: reject the top values so every letter is equally likely.
  let out = '';
  let i = 0;
  while (out.length < length) {
    if (i >= bytes.length) {
      crypto.getRandomValues(bytes);
      i = 0;
    }
    const b = bytes[i++];
    if (b < 224) out += ALPHABET[b % ALPHABET.length];
  }
  return out;
}

const SAFE = /^[A-Za-z0-9]{12,64}$/;

/** The link to send: opens the app's join screen. */
export function inviteLink(appUrl: string, shareId: string, code: string): string {
  return `${appUrl.replace(/#.*$/, '').replace(/\/?$/, '/')}#/join/${shareId}/${code}`;
}

/** Read an invite link (or just its "#/join/…" part). Null if it isn't one. */
export function parseInvite(text: string): { shareId: string; code: string } | null {
  const m = text.trim().match(/#\/join\/([^/\s?#]+)\/([^/\s?#]+)/);
  if (!m) return null;
  const [shareId, code] = [decodeURIComponent(m[1]), decodeURIComponent(m[2])];
  return SAFE.test(shareId) && SAFE.test(code) ? { shareId, code } : null;
}

/* ---------- losing access ---------- */

/** What one membership check found: still a member, refused, or no answer (offline). */
export type AccessCheck = 'member' | 'denied' | 'error';

/**
 * Whether a phone that was refused really lost the trip. A single refusal
 * can be a hiccup (for example while new rules are being published), so the
 * trip ends only after two refusals in a row, checked a while apart.
 */
export function accessVerdict(checks: AccessCheck[]): 'stay' | 'end' | 'wait' {
  const last = checks[checks.length - 1];
  if (last === 'member') return 'stay';
  if (checks.length >= 2 && last === 'denied' && checks[checks.length - 2] === 'denied') return 'end';
  return 'wait';
}

/** Seconds to wait before each membership check. */
export const RECHECK_DELAYS = [3, 30, 60, 120];
