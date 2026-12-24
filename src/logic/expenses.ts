import type { Expense, Trip } from '../model/schema';
import { fmtDate } from '../model/util';

/*
 * All money maths is done in whole minor units (cents, yen) so totals never
 * drift by a fraction of a cent. Each currency is settled on its own: no
 * exchange rates are guessed.
 */

const digitCache = new Map<string, number>();

/**
 * The currency a new expense starts with: the local money you last used on
 * this trip, else its first local currency, else the home currency.
 */
export function newExpenseCurrency(trip: Trip): string {
  const local = trip.currencies.filter((c) => c !== trip.baseCurrency);
  const last = [...trip.expenses].sort((a, b) => b.createdAt - a.createdAt).find((e) => local.includes(e.currency));
  return last?.currency ?? local[0] ?? trip.baseCurrency;
}

/** The rate behind a cash exchange: how much foreign money one unit of home money bought. NaN until both amounts are in. */
export function rateFromExchange(gave: number, got: number): number {
  return gave > 0 && got > 0 ? Number((got / gave).toPrecision(7)) : NaN;
}

/** Decimal places used by a currency: 2 for EUR and BND, 0 for JPY and KRW. */
export function minorDigits(currency: string): number {
  let d = digitCache.get(currency);
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      d = 2;
    }
    digitCache.set(currency, d);
  }
  return d;
}

export const toMinor = (amount: number, cur: string) => Math.round(amount * 10 ** minorDigits(cur));
export const fromMinor = (minor: number, cur: string) => minor / 10 ** minorDigits(cur);

export function fmtMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency, currencyDisplay: 'code' })
      .format(amount)
      .replace(/\u00a0/g, ' ');
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

/** Split a whole amount among `n` weights, handing leftover units to the largest remainders. */
function apportion(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]++;
    left--;
  }
  return out;
}

/** Equal shares of `amount` for each id, in currency units, adding up exactly. */
export function splitEqual(amount: number, currency: string, ids: string[]): Record<string, number> {
  const parts = apportion(toMinor(amount, currency), ids.map(() => 1));
  return Object.fromEntries(ids.map((id, i) => [id, fromMinor(parts[i], currency)]));
}

/**
 * Who owes what for one expense, in minor units, always adding up to the amount.
 * Shares are treated as proportions, so slightly-off custom shares still balance.
 * No shares at all means the payer covers it alone.
 */
export function owedMinor(e: Expense, travellerIds: string[], total = toMinor(e.amount, e.currency)): Record<string, number> {
  const ids = travellerIds.filter((id) => (e.shares[id] ?? 0) > 0);
  if (!ids.length) return { [e.paidBy]: total };
  const parts = apportion(total, ids.map((id) => e.shares[id]));
  return Object.fromEntries(ids.map((id, i) => [id, parts[i]]));
}

/** The card charge in the trip's base currency, if it has been entered. */
export function chargedAmount(trip: Trip, e: Pick<Expense, 'method' | 'charged'>): number {
  return e.method === 'card' && e.charged && e.charged.base === trip.baseCurrency && e.charged.amount > 0 ? e.charged.amount : 0;
}

/**
 * How many units of the expense currency one unit of the base bought
 * (1 BND = 112.5 JPY → 112.5), or 0 when it isn't known yet.
 * Cash: its own rate, else the trip's cash rate. Card: worked out from the
 * amount actually charged to the card.
 */
export function rateFor(trip: Trip, e: Pick<Expense, 'currency' | 'amount' | 'method' | 'rate' | 'charged'>): number {
  const base = trip.baseCurrency;
  if (e.currency === base) return 1;
  if (e.method === 'card') {
    const c = chargedAmount(trip, e);
    return c ? e.amount / c : 0;
  }
  if (e.rate && e.rate.base === base && e.rate.perBase > 0) return e.rate.perBase;
  const r = trip.rates?.[e.currency];
  return r && r.base === base && r.cash > 0 ? r.cash : 0;
}

/** The expense in base-currency minor units, or null if it can't be converted yet. */
export function toBaseMinor(trip: Trip, e: Expense): number | null {
  const base = trip.baseCurrency;
  if (e.currency === base) return toMinor(e.amount, base);
  if (e.method === 'card') {
    const c = chargedAmount(trip, e);
    return c ? toMinor(c, base) : null;
  }
  const rate = rateFor(trip, e);
  return rate ? toMinor(e.amount / rate, base) : null;
}

/** Totals per category in the base currency (converted expenses only), biggest first. */
export function totalsByCategory(trip: Trip): { id: string; name: string; emoji: string; total: number; count: number }[] {
  const cats = trip.expenseCategories ?? [];
  const m = new Map<string, { total: number; count: number }>();
  for (const e of trip.expenses) {
    const v = toBaseMinor(trip, e);
    if (v === null) continue;
    const k = cats.some((c) => c.id === e.category) ? e.category : '';
    const x = m.get(k) ?? { total: 0, count: 0 };
    x.total += v;
    x.count++;
    m.set(k, x);
  }
  return [...m]
    .map(([id, x]) => {
      const c = cats.find((y) => y.id === id);
      return { id, name: c?.name ?? 'Other', emoji: c?.emoji ?? '🧾', total: fromMinor(x.total, trip.baseCurrency), count: x.count };
    })
    .sort((a, b) => b.total - a.total);
}

export function convert(amount: number, rate: number, base: string): number {
  return fromMinor(toMinor(amount / rate, base), base);
}

/** Expenses that can't be converted yet: which currency and method need a rate. */
export function missingRates(trip: Trip): { currency: string; method: Expense['method']; count: number }[] {
  const out = new Map<string, { currency: string; method: Expense['method']; count: number }>();
  for (const e of trip.expenses) {
    if (rateFor(trip, e)) continue;
    const k = e.currency + e.method;
    const m = out.get(k) ?? { currency: e.currency, method: e.method, count: 0 };
    m.count++;
    out.set(k, m);
  }
  return [...out.values()];
}

export interface CurrencyTotals {
  currency: string;
  total: number;
  /** Per traveller, in currency units. */
  paid: Record<string, number>;
  share: Record<string, number>;
  /** paid − share: positive means they are owed money. */
  net: Record<string, number>;
  count: number;
}

/** What was spent in each currency, before any conversion. */
export function spentByCurrency(trip: Trip): { currency: string; total: number; count: number }[] {
  const m = new Map<string, { total: number; count: number }>();
  for (const e of trip.expenses) {
    const c = m.get(e.currency) ?? { total: 0, count: 0 };
    c.total += toMinor(e.amount, e.currency);
    c.count++;
    m.set(e.currency, c);
  }
  return [...m].map(([currency, c]) => ({ currency, total: fromMinor(c.total, currency), count: c.count }));
}

/**
 * Totals for settling up. Everything with a rate is converted into the base
 * currency; anything still missing a rate stays in its own currency so it
 * isn't lost. The base currency comes first.
 */
export function totalsByCurrency(trip: Trip): CurrencyTotals[] {
  const ids = trip.travellers.map((t) => t.id);
  const by = new Map<string, { total: number; paid: Record<string, number>; share: Record<string, number>; count: number }>();
  for (const e of trip.expenses) {
    const inBase = toBaseMinor(trip, e);
    const cur = inBase === null ? e.currency : trip.baseCurrency;
    const m = inBase ?? toMinor(e.amount, e.currency);
    let c = by.get(cur);
    if (!c) {
      c = { total: 0, paid: Object.fromEntries(ids.map((i) => [i, 0])), share: Object.fromEntries(ids.map((i) => [i, 0])), count: 0 };
      by.set(cur, c);
    }
    c.total += m;
    c.count++;
    c.paid[e.paidBy] = (c.paid[e.paidBy] ?? 0) + m;
    for (const [id, v] of Object.entries(owedMinor(e, ids, m))) c.share[id] = (c.share[id] ?? 0) + v;
  }
  const order = [trip.baseCurrency, ...trip.currencies];
  return [...by.entries()]
    .sort(([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b))
    .map(([currency, c]) => {
      const f = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, fromMinor(v, currency)]));
      const net = Object.fromEntries(Object.keys(c.paid).map((k) => [k, fromMinor(c.paid[k] - (c.share[k] ?? 0), currency)]));
      return { currency, total: fromMinor(c.total, currency), paid: f(c.paid), share: f(c.share), net, count: c.count };
    });
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
  currency: string;
}

/**
 * Fewest payments that clear the balances (in minor units, summing to zero).
 * With up to six people it finds the most groups that settle among themselves,
 * which gives the true minimum; each group is then paid off greedily.
 */
export function settleMinor(net: Record<string, number>): { from: string; to: string; amount: number }[] {
  const people = Object.entries(net).filter(([, v]) => v !== 0);
  const n = people.length;
  if (!n) return [];
  const sums = new Array<number>(1 << n).fill(0);
  for (let m = 1; m < 1 << n; m++) {
    const low = Math.log2(m & -m);
    sums[m] = sums[m & (m - 1)] + people[low][1];
  }
  // best[m]: most zero-sum groups that m can be split into (m must sum to zero).
  const best = new Map<number, { count: number; first: number }>();
  const solve = (m: number): number => {
    if (m === 0) return 0;
    const hit = best.get(m);
    if (hit) return hit.count;
    const low = m & -m;
    let top = { count: 1, first: m };
    for (let s = (m - 1) & m; s > 0; s = (s - 1) & m) {
      if (!(s & low) || sums[s] !== 0) continue;
      const c = 1 + solve(m ^ s);
      if (c > top.count) top = { count: c, first: s };
    }
    best.set(m, top);
    return top.count;
  };
  const out: { from: string; to: string; amount: number }[] = [];
  let rest = (1 << n) - 1;
  if (n > 16) rest = 0; // never happens (max 6 travellers), but don't hang
  while (rest) {
    solve(rest);
    const g = best.get(rest)!.first;
    rest ^= g;
    const debt = people.filter((_, i) => g & (1 << i)).map(([id, v]) => ({ id, v }));
    const payers = debt.filter((p) => p.v < 0).sort((a, b) => a.v - b.v);
    const getters = debt.filter((p) => p.v > 0).sort((a, b) => b.v - a.v);
    let i = 0;
    let j = 0;
    while (i < payers.length && j < getters.length) {
      const amt = Math.min(-payers[i].v, getters[j].v);
      out.push({ from: payers[i].id, to: getters[j].id, amount: amt });
      payers[i].v += amt;
      getters[j].v -= amt;
      if (payers[i].v === 0) i++;
      if (getters[j].v === 0) j++;
    }
  }
  return out;
}

export function settleUp(trip: Trip): Transfer[] {
  return totalsByCurrency(trip).flatMap((t) => {
    const net = Object.fromEntries(Object.entries(t.net).map(([k, v]) => [k, toMinor(v, t.currency)]));
    return settleMinor(net).map((x) => ({ ...x, amount: fromMinor(x.amount, t.currency), currency: t.currency }));
  });
}

const nameOf = (trip: Trip, id: string) => trip.travellers.find((t) => t.id === id)?.name ?? '(removed)';

/** Plain-text summary to paste into a chat. */
export function summaryText(trip: Trip): string {
  const totals = totalsByCurrency(trip);
  const lines = [`${trip.name}: expenses`];
  if (!totals.length) return lines.concat('No expenses yet.').join('\n');
  for (const t of totals) {
    lines.push('', `${t.currency}: ${fmtMoney(t.total, t.currency)} spent (${t.count} item${t.count === 1 ? '' : 's'})`);
    for (const p of trip.travellers) {
      if (!t.paid[p.id] && !t.share[p.id]) continue;
      lines.push(`  ${p.name}: paid ${fmtMoney(t.paid[p.id] ?? 0, t.currency)}, share ${fmtMoney(t.share[p.id] ?? 0, t.currency)}`);
    }
  }
  const moves = settleUp(trip);
  lines.push('', 'To settle up:');
  if (!moves.length) lines.push('  Everyone is square.');
  for (const m of moves) lines.push(`  ${nameOf(trip, m.from)} pays ${nameOf(trip, m.to)} ${fmtMoney(m.amount, m.currency)}`);
  const used = rateLines(trip);
  if (used.length) lines.push('', 'Rates used:', ...used.map((l) => '  ' + l));
  if (trip.expenses.some((e) => chargedAmount(trip, e) && e.currency !== trip.baseCurrency)) {
    lines.push(`  Card payments: the amount charged in ${trip.baseCurrency}`);
  }
  const missing = missingRates(trip);
  if (missing.length) {
    lines.push('', `Not yet in ${trip.baseCurrency}: ` + missing.map((m) => `${m.count} ${m.currency} ${m.method}`).join(', '));
  }
  return lines.join('\n');
}

const fmtRate = (n: number) => String(+n.toPrecision(6));

/** "1 BND = 112.5 JPY (cash)" for each cash rate actually used. */
export function rateLines(trip: Trip): string[] {
  const seen = new Set<string>();
  for (const e of trip.expenses) {
    if (e.method !== 'cash' || e.currency === trip.baseCurrency) continue;
    const r = rateFor(trip, e);
    if (!r) continue;
    const own = e.rate && e.rate.base === trip.baseCurrency;
    seen.add(`1 ${trip.baseCurrency} = ${fmtRate(r)} ${e.currency} (cash${own ? `, ${e.what || e.business || 'one payment'}` : ''})`);
  }
  return [...seen];
}

/** Spreadsheet cells can run formulas: neutralise text that starts like one. */
function cell(v: string | number): string {
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function expensesCsv(trip: Trip): string {
  const ids = trip.travellers.map((t) => t.id);
  const base = trip.baseCurrency;
  const bd = minorDigits(base);
  const head = [
    'Date', 'What for', 'Note', 'Category', 'Currency', 'Amount', 'Method', `Rate (1 ${base} =)`, `Amount ${base}`, 'Paid by',
    ...trip.travellers.map((t) => `${t.name} share ${base}`), 'Receipts',
  ];
  const rows = sortExpenses(trip.expenses).map((e) => {
    const inBase = toBaseMinor(trip, e);
    const owed = inBase === null ? null : owedMinor(e, ids, inBase);
    const rate = rateFor(trip, e);
    const cat = trip.expenseCategories?.find((c) => c.id === e.category);
    return [
      e.date,
      e.what,
      e.business,
      cat?.name ?? '',
      e.currency,
      e.amount.toFixed(minorDigits(e.currency)),
      e.method,
      rate ? fmtRate(rate) : '',
      inBase === null ? '' : fromMinor(inBase, base).toFixed(bd),
      nameOf(trip, e.paidBy),
      ...ids.map((id) => (owed ? fromMinor(owed[id] ?? 0, base).toFixed(bd) : '')),
      e.receiptIds.length,
    ];
  });
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Newest first; undated last. */
export function sortExpenses(list: Expense[]): Expense[] {
  return [...list].sort((a, b) => (b.date || '0').localeCompare(a.date || '0') || b.createdAt - a.createdAt);
}

export function dayLabel(trip: Trip, date: string): string {
  if (!date) return 'No date';
  const i = trip.days.findIndex((d) => d.date === date);
  const d = fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
  return i >= 0 ? `Day ${i + 1} · ${d}` : d;
}
