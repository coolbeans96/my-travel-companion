import type { Bag, PackingItem, Trip } from '../model/schema';
import { DEFAULT_PACKING_CATEGORIES } from '../model/factory';
import { BAG_LABEL } from './luggage';
import { newId } from '../model/util';

/*
 * Packing rules.
 * - An item lists who needs it. Normally each of them packs their own.
 * - A shared item (adapter, first-aid kit) is done once any one of them packs it.
 */

export const needs = (k: PackingItem, tid: string) => k.travellerIds.includes(tid);
export const isPacked = (k: PackingItem, tid: string) => (k.shared ? k.packedBy.length > 0 : k.packedBy.includes(tid));
/** Done for everyone who needs it. */
export const fullyPacked = (k: PackingItem) => (k.shared ? k.packedBy.length > 0 : k.travellerIds.every((t) => k.packedBy.includes(t)));

/** Packed and total for one traveller, or for the whole party (shared items count once). */
export function packProgress(trip: Trip, tid?: string): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const k of trip.packing.items) {
    if (tid) {
      if (!needs(k, tid)) continue;
      total++;
      if (isPacked(k, tid)) done++;
    } else if (k.shared) {
      total++;
      if (k.packedBy.length) done++;
    } else {
      total += k.travellerIds.length;
      done += k.travellerIds.filter((t) => k.packedBy.includes(t)).length;
    }
  }
  return { done, total };
}

export function setPacked(k: PackingItem, tid: string, on: boolean): PackingItem {
  if (k.shared) return { ...k, packedBy: on ? [tid] : [] };
  const set = new Set(k.packedBy);
  if (on) set.add(tid);
  else set.delete(tid);
  return { ...k, packedBy: k.travellerIds.filter((t) => set.has(t)) };
}

/** Who packed a shared item for everyone ('' while nobody has). */
export const sharedPacker = (k: PackingItem) => (k.shared ? (k.packedBy[0] ?? '') : '');

/*
 * Which bag an item goes in. Each person who needs it can pick their own bag;
 * a shared item has one bag for everyone, kept under the key ''.
 */
export const bagKey = (k: PackingItem, tid: string) => (k.shared ? '' : tid);
export const bagOf = (k: PackingItem, tid: string) => k.bagIds?.[bagKey(k, tid)] ?? '';

/** Set (or clear, with '') the bag for one person, or for everyone on a shared item. */
export function setBag(k: PackingItem, tid: string, bagId: string): PackingItem {
  const next = { ...k.bagIds };
  if (bagId) next[bagKey(k, tid)] = bagId;
  else delete next[bagKey(k, tid)];
  return tidyBags({ ...k, bagIds: next }, null);
}

/**
 * Keep bag choices in step with the item: only people who need it, one bag
 * for a shared item, only bags that still exist. Left out when empty.
 * Pass bagIds = null to skip the "still exists" check.
 */
export function tidyBags(k: PackingItem, bagIds: Set<string> | null): PackingItem {
  const src = k.bagIds ?? {};
  const out: Record<string, string> = {};
  const ok = (b: unknown): b is string => typeof b === 'string' && !!b && (!bagIds || bagIds.has(b));
  if (k.shared) {
    // Turning an item into a shared one keeps the first bag anyone picked.
    const first = [src[''], ...k.travellerIds.map((t) => src[t])].find(ok);
    if (first) out[''] = first;
  } else {
    for (const t of k.travellerIds) if (ok(src[t])) out[t] = src[t];
  }
  const { bagIds: _drop, ...rest } = k;
  return Object.keys(out).length ? { ...rest, bagIds: out } : rest;
}

/** A bag's name for lists and pickers: its own name, or "Ana’s cabin bag". */
export function bagName(trip: Trip, b: Bag): string {
  if (b.name) return b.name;
  const kind = BAG_LABEL[b.kind];
  const owner = trip.travellers.find((t) => t.id === b.travellerId)?.name;
  const same = trip.packing.bags.filter((x) => x.travellerId === b.travellerId && x.kind === b.kind && !x.name);
  const n = same.length > 1 ? ` ${same.indexOf(b) + 1}` : '';
  return trip.travellers.length > 1 && owner ? `${owner}’s ${kind.toLowerCase()}${n}` : `${kind}${n}`;
}

/** What goes in a bag: item names (with whose, when not the bag owner's) and whether each is packed yet. */
export function bagContents(trip: Trip, b: Bag): { id: string; name: string; packed: boolean }[] {
  const out: { id: string; name: string; packed: boolean }[] = [];
  for (const k of trip.packing.items) {
    for (const [key, bid] of Object.entries(k.bagIds ?? {})) {
      if (bid !== b.id) continue;
      const whose = key && key !== b.travellerId ? trip.travellers.find((t) => t.id === key)?.name : '';
      out.push({
        id: `${k.id}-${key}`,
        name: whose ? `${k.name} (${whose}’s)` : k.name,
        packed: key ? k.packedBy.includes(key) : k.packedBy.length > 0,
      });
    }
  }
  return out;
}

/** "socks, hat, gloves" → three names; blanks and repeats dropped. */
export function splitNames(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,\n]/)) {
    const n = raw.trim().replace(/\s+/g, ' ');
    if (n && !seen.has(n.toLowerCase())) {
      seen.add(n.toLowerCase());
      out.push(n);
    }
  }
  return out;
}

export function newPackingItem(trip: Trip, name: string, category: string, who?: string[]): PackingItem {
  return {
    id: newId('k'),
    name: name.trim().slice(0, 120),
    category,
    travellerIds: who?.length ? who : trip.travellers.map((t) => t.id),
    shared: false,
    packedBy: [],
  };
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ');

/** Add a category (case-insensitive duplicates are ignored). Returns the name used. */
export function addCategory(trip: Trip, name: string): string {
  const n = norm(name).slice(0, 40);
  const have = trip.packing.categories.find((c) => c.toLowerCase() === n.toLowerCase());
  if (have) return have;
  trip.packing.categories.push(n);
  return n;
}

export function renameCategory(trip: Trip, from: string, to: string): boolean {
  const n = norm(to).slice(0, 40);
  if (!n || trip.packing.categories.some((c) => c !== from && c.toLowerCase() === n.toLowerCase())) return false;
  trip.packing.categories = trip.packing.categories.map((c) => (c === from ? n : c));
  for (const k of trip.packing.items) if (k.category === from) k.category = n;
  for (const g of trip.packing.ideas) if (g.category === from) g.category = n;
  return true;
}

/** Remove a category; its items move to "Other". */
export function removeCategory(trip: Trip, name: string) {
  const moving = trip.packing.items.some((k) => k.category === name);
  trip.packing.categories = trip.packing.categories.filter((c) => c !== name);
  if (moving) {
    const other = addCategory(trip, 'Other');
    for (const k of trip.packing.items) if (k.category === name) k.category = other;
  }
}

/*
 * Your own categories, remembered on this device so every trip offers them
 * next to the suggested ones.
 */
const MY_CATS = 'tc.packcats';
export function myCategories(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(MY_CATS) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function rememberCategory(name: string) {
  const n = norm(name);
  if (!n || DEFAULT_PACKING_CATEGORIES.some((c) => c.toLowerCase() === n.toLowerCase())) return;
  const list = myCategories().filter((c) => c.toLowerCase() !== n.toLowerCase());
  try {
    localStorage.setItem(MY_CATS, JSON.stringify([...list, n].slice(-30)));
  } catch {
    // Storage full: the category still exists in this trip.
  }
}
export function forgetCategory(name: string) {
  try {
    localStorage.setItem(MY_CATS, JSON.stringify(myCategories().filter((c) => c !== name)));
  } catch {
    // Nothing to do.
  }
}

/** Categories offered to add: suggested ones and your own, minus those already in the trip. */
export function categorySuggestions(trip: Trip): { suggested: string[]; mine: string[] } {
  const have = new Set(trip.packing.categories.map((c) => c.toLowerCase()));
  return {
    suggested: DEFAULT_PACKING_CATEGORIES.filter((c) => !have.has(c.toLowerCase())),
    mine: myCategories().filter((c) => !have.has(c.toLowerCase())),
  };
}
