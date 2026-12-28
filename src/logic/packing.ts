import type { PackingItem, Trip } from '../model/schema';
import { DEFAULT_PACKING_CATEGORIES } from '../model/factory';
import { newId } from '../model/util';
import { dropNeeder, packedFor, tidyPacker } from '../model/packer';

export { ANYONE, OWN, dropPerson, packerChoice, setPacker, withPacker } from '../model/packer';

/*
 * Packing rules.
 * - An item lists who needs it. Normally each of them packs their own.
 * - A shared item (adapter, first-aid kit) is done once any one of them packs it.
 * - A named person can pack it instead, also for someone else: it's on both their lists.
 */

export const needs = (k: PackingItem, tid: string) => k.travellerIds.includes(tid);
/** On someone's list: they need it, or they pack it for someone else. */
export const onList = (k: PackingItem, tid: string) => needs(k, tid) || k.packer === tid;
export const isPacked = (k: PackingItem, tid: string) => (k.shared || k.packer ? k.packedBy.length > 0 : k.packedBy.includes(tid));
/** Done for everyone who needs it. */
export const fullyPacked = (k: PackingItem) => (k.shared ? k.packedBy.length > 0 : k.travellerIds.every((t) => k.packedBy.includes(t)));

/** Packed and total for one traveller, or for the whole party (shared items count once). */
export function countPacked(items: PackingItem[], tid?: string): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const k of items) {
    if (tid) {
      if (!onList(k, tid)) continue;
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
export const packProgress = (trip: Trip, tid?: string) => countPacked(trip.packing.items, tid);

export function setPacked(k: PackingItem, tid: string, on: boolean): PackingItem {
  if (k.packer) return packedFor(k, on);
  if (k.shared) return { ...k, packedBy: on ? [needs(k, tid) ? tid : k.travellerIds[0]] : [] };
  const set = new Set(k.packedBy);
  if (on) set.add(tid);
  else set.delete(tid);
  return { ...k, packedBy: k.travellerIds.filter((t) => set.has(t)) };
}

/**
 * Change whether one person needs an item. Their tick goes with them, and an
 * item only one person needs isn't shared. Null when nobody would need it.
 */
export function setNeed(k: PackingItem, order: string[], tid: string, on: boolean): PackingItem | null {
  const travellerIds = order.filter((id) => (id === tid ? on : k.travellerIds.includes(id)));
  if (!travellerIds.length) return null;
  const next = on ? { ...k, travellerIds } : dropNeeder(k, tid);
  const known = { ...next, travellerIds, shared: next.shared && travellerIds.length > 1, packedBy: next.packedBy.filter((id) => travellerIds.includes(id)) };
  return tidyBags(tidyPacker(known), null);
}

/** Who packed a shared item for everyone ('' while nobody has). */
export const sharedPacker = (k: PackingItem) => (k.shared && !k.packer ? (k.packedBy[0] ?? '') : '');

/*
 * Which bag an item goes in was a choice until December 2026 (the owner found
 * it too much). What people had chosen is kept in `bagIds`, for phones with an
 * older version: by person, or under '' for a shared item.
 */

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

/** A category's own emoji, if its name starts with one. */
const EMOJI = /^(\p{RI}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*)\s*/u;
const LOOKS: [RegExp, string][] = [
  [/document|money|passport/i, '📄'], [/cloth|shoe/i, '👕'], [/electr|tech|charg/i, '🔌'], [/toilet|medic|health/i, '🧴'],
  [/baby|kid|child/i, '🍼'], [/morning|last minute/i, '⏰'], [/food|snack/i, '🍪'], [/beach|swim/i, '🏖️'], [/^other$/i, '📦'],
];
export const categoryEmoji = (c: string) => c.match(EMOJI)?.[1] ?? LOOKS.find(([re]) => re.test(c))?.[1] ?? '🏷️';
const TONES = LOOKS.length;
/**
 * A background colour (0 to 8) for each category. The usual ones always get the
 * same; others get one from their name, or the next that's free, so two
 * categories only share a colour once all are used.
 */
export function categoryTones(cats: string[]): Map<string, number> {
  const usual = (c: string) => LOOKS.findIndex(([re]) => re.test(categoryLabel(c)));
  const out = new Map<string, number>();
  const used = new Set<number>();
  for (const c of cats) {
    const n = usual(c);
    if (n < 0 || used.has(n)) continue;
    out.set(c, n);
    used.add(n);
  }
  for (const c of cats) {
    if (out.has(c)) continue;
    let n = [...categoryLabel(c).toLowerCase()].reduce((h, x) => (h * 31 + x.codePointAt(0)!) % 9973, 7) % TONES;
    if (used.size < TONES) while (used.has(n)) n = (n + 1) % TONES;
    out.set(c, n);
    used.add(n);
  }
  return out;
}
export const categoryLabel = (c: string) => c.replace(EMOJI, '') || c;
const sameCategory = (a: string, b: string) => categoryLabel(a).toLowerCase() === categoryLabel(b).toLowerCase();

/** The name to store: the emoji goes in only when it isn't the one the name gets anyway. Null when `emoji` isn't one emoji. */
export function nameCategory(emoji: string, name: string): string | null {
  const e = emoji.trim();
  const n = norm(name).replace(EMOJI, '');
  if (!e) return n;
  if (e.match(EMOJI)?.[0] !== e) return null;
  return n && e !== categoryEmoji(n) ? `${e} ${n}` : n;
}

/** What's typed in a category's emoji box: a new emoji takes the place of the old one. */
export function typeEmoji(typed: string, was: string): string {
  const all: string[] = [];
  let rest = typed.trim();
  for (let m = rest.match(EMOJI); m; m = rest.match(EMOJI)) {
    all.push(m[1]);
    rest = rest.slice(m[0].length);
  }
  return rest || all.length < 2 ? typed.trim() : all.find((e) => e !== was) ?? was;
}

/** Every category in order, with any that only an item knows about (left over from two phones changing at once) last. */
export const categoriesOf = (trip: Trip) => [...new Set([...trip.packing.categories, ...trip.packing.items.map((k) => k.category)])];

/** Add a category (one with the same name is used instead). Returns the name used. */
export function addCategory(trip: Trip, name: string): string {
  const n = norm(name).slice(0, 40);
  const have = trip.packing.categories.find((c) => sameCategory(c, n));
  if (have) return have;
  trip.packing.categories.push(n);
  return n;
}

export function renameCategory(trip: Trip, from: string, to: string): boolean {
  const n = norm(to).slice(0, 60);
  if (!n || trip.packing.categories.some((c) => c !== from && sameCategory(c, n))) return false;
  trip.packing.categories = trip.packing.categories.map((c) => (c === from ? n : c));
  for (const k of trip.packing.items) if (k.category === from) k.category = n;
  for (const g of trip.packing.ideas) if (g.category === from) g.category = n;
  return true;
}

interface GoneCategory { name: string; at: number; moved: string[]; other: string; madeOther: boolean }

/** Remove a category; its items move to "Other". Returns what putCategoryBack needs. */
export function removeCategory(trip: Trip, name: string): GoneCategory {
  const at = trip.packing.categories.indexOf(name);
  const moving = trip.packing.items.filter((k) => k.category === name);
  trip.packing.categories = trip.packing.categories.filter((c) => c !== name);
  const count = trip.packing.categories.length;
  const other = moving.length ? addCategory(trip, 'Other') : '';
  for (const k of moving) k.category = other;
  return { name, at, moved: moving.map((k) => k.id), other, madeOther: trip.packing.categories.length > count };
}

/** Undo removeCategory, leaving alone anything changed since. */
export function putCategoryBack(trip: Trip, gone: GoneCategory) {
  const p = trip.packing;
  if (gone.at >= 0 && !p.categories.some((c) => sameCategory(c, gone.name))) p.categories.splice(gone.at, 0, gone.name);
  const name = p.categories.find((c) => sameCategory(c, gone.name)) ?? gone.name;
  for (const k of p.items) if (gone.moved.includes(k.id) && k.category === gone.other) k.category = name;
  if (gone.madeOther && !p.items.some((k) => k.category === gone.other)) p.categories = p.categories.filter((c) => c !== gone.other);
}

/** Put the things named in `ids` in that order, in the places they already had; everything else stays put. */
export function reorder<T>(list: T[], ids: string[], idOf: (x: T) => string): T[] {
  const want = ids.flatMap((id) => list.filter((x) => idOf(x) === id).slice(0, 1));
  const set = new Set(want);
  let n = 0;
  return list.map((x) => (set.has(x) ? want[n++] : x));
}

/** `by` is 'cat', 'item', or 'p:' and a person's id: what they still have to pack comes first. */
export function sortItems(trip: Trip, items: PackingItem[], by: string): PackingItem[] {
  const cats = categoriesOf(trip);
  const cat = (k: PackingItem) => cats.indexOf(k.category);
  if (by === 'item') return [...items].sort((a, b) => a.name.localeCompare(b.name));
  if (!by.startsWith('p:')) return [...items].sort((a, b) => cat(a) - cat(b));
  const theirs = (k: PackingItem) => (k.packer ? k.packer === by.slice(2) : needs(k, by.slice(2)));
  const rank = (k: PackingItem) => (!theirs(k) ? 2 : isPacked(k, by.slice(2)) ? 1 : 0);
  return [...items].sort((a, b) => rank(a) - rank(b) || cat(a) - cat(b));
}

/** One letter each; two when first letters clash; a number if those clash too. */
export function initials(names: string[]): string[] {
  const cut = (n: string, k: number) => [...n.trim()].slice(0, k).join('');
  const one = names.map((n) => cut(n, 1).toUpperCase() || '?');
  const short = names.map((n, i) => (one.filter((x) => x === one[i]).length > 1 ? one[i] + [...cut(n, 2)].slice(1).join('').toLowerCase() : one[i]));
  return short.map((x, i) => (short.filter((y) => y === x).length > 1 ? one[i] + short.slice(0, i + 1).filter((y) => y === x).length : x));
}

/** The words that matter: capitals, simple plurals and amounts such as "x5" are ignored. */
const words = (s: string) => {
  const all = s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  return all.filter((w) => !/^(x?\d+x?|x)$/.test(w))
    .map((w) => (/(ss|us|is)$/.test(w) || w.length < 4 ? w : /(ch|sh|x|ss)es$/.test(w) ? w.slice(0, -2) : w.replace(/s$/, '')));
};
const wordKey = (s: string) => words(s).sort().join(' ');
export const sameItem = (a: string, b: string) => norm(a).toLowerCase() === norm(b).toLowerCase() || (!!wordKey(a) && wordKey(a) === wordKey(b));
/** One name's words are all in the other: "hat" and "sun hat". */
export function nearItem(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  return x.length > 0 && y.length > 0 && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w)));
}

/** Where a new item probably goes: with a matching idea or similar item, else the last category picked, else Other. */
export function guessCategory(trip: Trip, name: string, last: string): string {
  const cats = categoriesOf(trip);
  const idea = trip.packing.ideas.find((g) => cats.includes(g.category) && g.items.some((n) => nearItem(n, name)));
  const like = trip.packing.items.find((k) => nearItem(k.name, name));
  if (idea) return idea.category;
  if (like) return like.category;
  return cats.includes(last) ? last : cats.find((c) => sameCategory(c, 'Other')) ?? cats[0] ?? 'Other';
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
  if (!n || DEFAULT_PACKING_CATEGORIES.some((c) => sameCategory(c, n))) return;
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
  const have = (c: string) => trip.packing.categories.some((x) => sameCategory(x, c));
  return {
    suggested: DEFAULT_PACKING_CATEGORIES.filter((c) => !have(c)),
    mine: myCategories().filter((c) => !have(c)),
  };
}
