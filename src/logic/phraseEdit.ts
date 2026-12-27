import type { Phrase, Phrasebook, TaxiCard } from '../model/schema';
import { deepEqual } from '../sync/merge';
import { fieldNow } from './formMerge';

/**
 * Saving phrases, groups, taxi cards and emergency numbers. They have no ids,
 * and someone else may have added, moved or removed some since the form opened,
 * so a position can't be trusted. Each function gets `now`, the phrasebook as
 * saved, and `before`, the one on screen when the form opened, and finds the
 * entry by what it said then.
 */

type Same<T> = (before: T, now: T) => boolean;

/**
 * Where each entry of `before` is in `now`, or -1 when it's gone. The surest
 * matches are paired first, and each entry is used once, so an entry that was
 * removed is never mistaken for another one like it. Of two alike, the one
 * still in the same place is taken.
 */
function follow<T>(before: T[], now: T[], passes: Same<T>[]): number[] {
  const at = before.map(() => -1);
  const used = new Set<number>();
  for (const same of passes) {
    for (const inPlace of [true, false]) {
      before.forEach((b, i) => {
        if (at[i] >= 0) return;
        const j = now.findIndex((n, k) => !used.has(k) && (!inPlace || k === i) && same(b, n));
        if (j < 0) return;
        at[i] = j;
        used.add(j);
      });
    }
  }
  return at;
}

const both = (a: string, b: string) => !!a && a === b;

/* ---------- phrases ---------- */

export interface PhraseAt { gi: number; pi: number }
interface Spot extends PhraseAt { group: string; p: Phrase }

const spots = (pb: Phrasebook): Spot[] => pb.groups.flatMap((g, gi) => g.phrases.map((p, pi) => ({ gi, pi, group: g.name, p })));

/** Each phrase on screen with where it is now. */
function followPhrases(now: Phrasebook, before: Phrasebook): { was: Spot; is: Spot | undefined }[] {
  const [b, n] = [spots(before), spots(now)];
  const at = follow(b, n, [
    (x, y) => x.group === y.group && deepEqual(x.p, y.p),
    (x, y) => deepEqual(x.p, y.p),
    (x, y) => x.group === y.group && both(x.p.en, y.p.en),
    (x, y) => x.group === y.group && both(x.p.local, y.p.local),
    (x, y) => both(x.p.en, y.p.en),
  ]);
  return b.map((was, i) => ({ was, is: n[at[i]] }));
}

const phraseNow = (now: Phrasebook, before: Phrasebook, at: PhraseAt) =>
  followPhrases(now, before).find(({ was }) => was.gi === at.gi && was.pi === at.pi)?.is;

/** The group shown as number `gi`, under whatever name it has now. */
function groupNow(now: Phrasebook, before: Phrasebook, gi: number) {
  const at = follow(before.groups, now.groups, [
    (x, y) => x.name === y.name,
    // Renamed: it still holds some of the same phrases.
    (x, y) => x.phrases.some((p) => y.phrases.some((q) => deepEqual(p, q))),
  ]);
  return now.groups[at[gi]];
}

/** Keep what was typed; a box left alone keeps its newest words. */
function fields<T extends object>(opened: T, mine: T, now: T): T {
  const out = { ...now };
  for (const k of Object.keys(mine) as (keyof T)[]) {
    const v = fieldNow(opened[k], mine[k], now[k]);
    out[k] = (typeof v === 'string' ? v.trim() : v) as T[keyof T];
  }
  return out;
}

/** Save the phrase form. `at`: which phrase was opened, or null for a new one. `gi`: the group picked. */
export function putPhrase(now: Phrasebook, before: Phrasebook, at: PhraseAt | null, mine: Phrase, gi: number): void {
  const blank: Phrase = { en: '', local: '', roman: '' };
  const opened = at ? before.groups[at.gi].phrases[at.pi] : blank;
  const is = at ? phraseNow(now, before, at) : undefined;
  const moved = !at || at.gi !== gi;
  // Removed by someone else, and nothing was changed here: it stays removed.
  if (at && !is && !moved && deepEqual(opened, mine)) return;
  const next = fields(opened, mine, is?.p ?? opened);
  if (is && !moved) {
    now.groups[is.gi].phrases[is.pi] = next;
    return;
  }
  let group = groupNow(now, before, gi);
  if (is) now.groups[is.gi].phrases.splice(is.pi, 1);
  if (!group) {
    // Its group was removed meanwhile: bring it back rather than lose what was typed.
    group = { name: before.groups[gi].name, phrases: [] };
    now.groups.push(group);
  }
  group.phrases.push(next);
}

/** False when it isn't there any more, or changed so much that it can't be told apart. */
export function dropPhrase(now: Phrasebook, before: Phrasebook, at: PhraseAt): boolean {
  const is = phraseNow(now, before, at);
  if (is) now.groups[is.gi].phrases.splice(is.pi, 1);
  return !!is;
}

/* ---------- groups ---------- */

/** Remove a group with the phrases it had on screen. One added to it meanwhile keeps the group: then false. */
export function dropGroup(now: Phrasebook, before: Phrasebook, gi: number): boolean {
  const group = groupNow(now, before, gi);
  if (!group) return false;
  const seen = new Set(followPhrases(now, before).filter(({ was }) => was.gi === gi).map(({ is }) => is?.p));
  group.phrases = group.phrases.filter((p) => !seen.has(p));
  if (group.phrases.length) return false;
  now.groups.splice(now.groups.indexOf(group), 1);
  return true;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Rename a group, unless another one has that name or someone else removed or renamed it. */
export function nameGroup(now: Phrasebook, before: Phrasebook, gi: number, name: string): 'done' | 'taken' | 'gone' {
  const group = groupNow(now, before, gi);
  if (now.groups.some((g) => g !== group && sameName(g.name, name))) return 'taken';
  if (!group) return 'gone';
  group.name = name.trim();
  return 'done';
}

/** Add an empty group. False when there is one with that name. */
export function addGroup(now: Phrasebook, name: string): boolean {
  if (now.groups.some((g) => sameName(g.name, name))) return false;
  now.groups.push({ name: name.trim(), phrases: [] });
  return true;
}

/* ---------- taxi cards ---------- */

const taxiNow = (now: Phrasebook, before: Phrasebook, i: number) =>
  follow(before.taxiCards, now.taxiCards, [deepEqual, (x, y) => both(x.name, y.name), (x, y) => both(x.local, y.local)])[i];

/** Save the taxi card form. `i`: which card was opened, or null for a new one. */
export function putTaxi(now: Phrasebook, before: Phrasebook, i: number | null, mine: TaxiCard): void {
  const opened = i === null ? { name: '', local: '', address: '' } : before.taxiCards[i];
  const at = i === null ? -1 : taxiNow(now, before, i);
  if (i !== null && at < 0 && deepEqual(opened, mine)) return;
  const next = fields(opened, mine, now.taxiCards[at] ?? opened);
  if (at < 0) now.taxiCards.push(next);
  else now.taxiCards[at] = next;
}

export function dropTaxi(now: Phrasebook, before: Phrasebook, i: number): boolean {
  const at = taxiNow(now, before, i);
  if (at >= 0) now.taxiCards.splice(at, 1);
  return at >= 0;
}

/* ---------- emergency card ---------- */

/** A row in the form. `from`: its place on the card when the form opened; none for a new row. */
export interface EmergencyRow { label: string; number: string; from?: number }

/** Save the emergency card: only rows changed, added or taken out in the form change. */
export function putEmergency(now: Phrasebook, before: Phrasebook, rows: EmergencyRow[], notes: string): void {
  const at = follow(before.emergency, now.emergency, [deepEqual, (x, y) => both(x.label, y.label), (x, y) => both(x.number, y.number)]);
  const tidy = (r: { label: string; number: string }) => ({ label: r.label.trim() || 'Emergency', number: r.number.trim() });
  const mine = rows.filter((r) => r.label.trim() || r.number.trim());
  const list: ({ label: string; number: string } | null)[] = [...now.emergency];
  before.emergency.forEach((opened, i) => {
    const row = mine.find((r) => r.from === i);
    const j = at[i];
    if (!row) {
      if (j >= 0) list[j] = null;
      return;
    }
    const { label, number } = row;
    if (j >= 0) list[j] = tidy(fields(opened, { label, number }, now.emergency[j]));
    // Taken out by someone else but changed here: what was typed is kept.
    else if (!deepEqual(opened, { label, number })) list.push(tidy(row));
  });
  for (const r of mine) if (r.from === undefined) list.push(tidy(r));
  now.emergency = list.filter((r) => r !== null);
  now.emergencyNotes = fieldNow(before.emergencyNotes ?? '', notes, now.emergencyNotes ?? '').trim().slice(0, 2000);
}
