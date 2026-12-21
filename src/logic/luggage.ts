import type { Bag, BagAllowance, BagKind, Trip } from '../model/schema';

export const BAG_LABEL: Record<BagKind, string> = { checked: 'Checked bag', cabin: 'Cabin bag', personal: 'Personal item' };
export const BAG_KINDS: BagKind[] = ['checked', 'cabin', 'personal'];

export interface FoundAllowance {
  kind: BagKind;
  pieces: number;
  kg: number | null;
}

const kgNum = (s: string) => Math.round(parseFloat(s) * 10) / 10;

/**
 * Find baggage allowances in ticket text, e.g. "1 x 23kg checked",
 * "Hand baggage: 1 piece up to 7 kg", "Baggage 30K", "2PC".
 */
export function parseAllowance(raw: string): FoundAllowance[] {
  const text = raw.replace(/×/g, 'x').replace(/[ \t]+/g, ' ');
  const found = new Map<BagKind, FoundAllowance>();
  // Split into phrases; a comma only splits when another kind of bag follows ("23kg checked, 7kg cabin").
  const segs = text
    .split(/\n|;|\.\s|\|/)
    .flatMap((s) => s.split(/,\s(?=[^,]*(?:cabin|carry|hand|personal|check|hold|baggage|luggage))/i));
  for (const seg of segs) {
    let kind: BagKind | null = null;
    if (/personal item|under[- ]?seat/i.test(seg)) kind = 'personal';
    else if (/\bcabin\b|carry[- ]?on|hand[- ]?(baggage|luggage|bag|carry)/i.test(seg)) kind = 'cabin';
    else if (/check(ed)?[- ]?(in)?\s*(bag|baggage|luggage)|\bhold\b|baggage|luggage|allowance/i.test(seg)) kind = 'checked';
    if (!kind || found.has(kind)) continue;
    const hit = readNumbers(seg, kind);
    if (hit) found.set(kind, { kind, ...hit });
  }
  // E-ticket tables put "30K" or "1PC" under a BAGGAGE heading on another line.
  if (!found.has('checked') && /baggage|bag allowance/i.test(text)) {
    const pc = text.match(/\b(\d)PC\b/);
    const k = text.match(/\b(\d{1,2})K(?:G)?\b/);
    if (pc) found.set('checked', { kind: 'checked', pieces: +pc[1], kg: null });
    else if (k) found.set('checked', { kind: 'checked', pieces: 0, kg: +k[1] });
  }
  return BAG_KINDS.flatMap((k) => (found.has(k) ? [found.get(k)!] : []));
}

function readNumbers(seg: string, kind: BagKind): { pieces: number; kg: number | null } | null {
  const both = seg.match(/\b(\d)\s*x\s*(\d{1,2}(?:\.\d)?)\s*(?:kg|kgs|kilos?)\b/i);
  if (both) return { pieces: +both[1], kg: kgNum(both[2]) };
  const pc = seg.match(/\b(\d)\s*(?:pcs?|pieces?|bags?)\b/i) ?? seg.match(/\b(\d)P\b/);
  const kg = seg.match(/(\d{1,2}(?:\.\d)?)\s*(?:kg|kgs|kilos?)\b/i) ?? seg.match(/\b(\d{1,2})K\b/);
  if (!pc && !kg) return null;
  if (pc) return { pieces: +pc[1], kg: kg ? kgNum(kg[1]) : null };
  // Weight only: a cabin bag is one bag of that weight; checked is a total.
  return { pieces: kind === 'checked' ? 0 : 1, kg: kgNum(kg![1]) };
}

export function describeAllowance(a: Pick<BagAllowance, 'pieces' | 'kg'>): string {
  if (a.pieces > 0) return `${a.pieces} × ${a.kg !== null ? `${a.kg} kg` : 'bag (no weight given)'}`;
  return a.kg !== null ? `${a.kg} kg in total` : 'not set';
}

/** A traveller's allowance for a kind: their own, else the one for everyone. */
export function allowanceFor(trip: Trip, tid: string, kind: BagKind): BagAllowance | null {
  const own = trip.packing.allowances.find((a) => a.kind === kind && a.travellerId === tid);
  return own ?? trip.packing.allowances.find((a) => a.kind === kind && a.travellerId === '') ?? null;
}

export interface KindCheck {
  kind: BagKind;
  allowance: BagAllowance | null;
  bags: Bag[];
  totalKg: number;
  unweighed: number;
  problems: string[];
}

const kgText = (n: number) => `${Math.round(n * 10) / 10} kg`;

/** Each kind of bag a traveller has or is allowed, with anything over the limit. */
export function checkBags(trip: Trip, tid: string): KindCheck[] {
  const out: KindCheck[] = [];
  for (const kind of BAG_KINDS) {
    const bags = trip.packing.bags.filter((b) => b.travellerId === tid && b.kind === kind);
    const allowance = allowanceFor(trip, tid, kind);
    if (!bags.length && !allowance) continue;
    const totalKg = bags.reduce((s, b) => s + (b.weightKg ?? 0), 0);
    const problems: string[] = [];
    if (allowance) {
      if (allowance.pieces > 0 && bags.length > allowance.pieces)
        problems.push(`${bags.length} bags, but only ${allowance.pieces} allowed`);
      if (allowance.kg !== null) {
        if (allowance.pieces > 0) {
          for (const b of bags)
            if (b.weightKg !== null && b.weightKg > allowance.kg)
              problems.push(`${b.name || BAG_LABEL[kind]} is ${kgText(b.weightKg - allowance.kg)} over ${allowance.kg} kg`);
        } else if (totalKg > allowance.kg) problems.push(`${kgText(totalKg - allowance.kg)} over the ${allowance.kg} kg total`);
      }
    }
    out.push({ kind, allowance, bags, totalKg, unweighed: bags.filter((b) => b.weightKg === null).length, problems });
  }
  return out;
}

/** Room left under a bag's limit, or null when there's no weight limit to compare. */
export function roomLeft(trip: Trip, b: Bag): number | null {
  const a = allowanceFor(trip, b.travellerId, b.kind);
  if (!a || a.kg === null || b.weightKg === null) return null;
  if (a.pieces > 0) return Math.round((a.kg - b.weightKg) * 10) / 10;
  const total = trip.packing.bags
    .filter((x) => x.travellerId === b.travellerId && x.kind === b.kind)
    .reduce((s, x) => s + (x.weightKg ?? 0), 0);
  return Math.round((a.kg - total) * 10) / 10;
}

/** Text of a booking that might mention baggage. */
export const bookingText = (b: { title: string; details: string; notes: string; seat: string }) =>
  [b.title, b.details, b.notes, b.seat].join('\n');

export const isFlight = (b: { kind: string; title: string }) => /flight|air|plane/i.test(b.kind) || /\bflight\b/i.test(b.title);
