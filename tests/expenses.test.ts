import { describe, expect, it } from 'vitest';
import {
  expensesCsv,
  minorDigits,
  missingRates,
  newExpenseCurrency,
  owedMinor,
  rateFromExchange,
  rateFor,
  settleMinor,
  settleUp,
  splitEqual,
  summaryText,
  totalsByCategory,
  totalsByCurrency,
} from '../src/logic/expenses';
import { createTrip } from '../src/model/factory';
import type { Expense, Trip } from '../src/model/schema';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';

function tripWith(names: string[], base = 'BND'): Trip {
  return createTrip({ name: 'T', startDate: '2027-01-01', endDate: '2027-01-03', baseCurrency: base, travellerNames: names });
}
let n = 0;
function exp(t: Trip, paidBy: number, amount: number, currency: string, shares?: Record<number, number>): Expense {
  const ids = t.travellers.map((x) => x.id);
  const sh = shares
    ? Object.fromEntries(Object.entries(shares).map(([i, v]) => [ids[+i], v]))
    : splitEqual(amount, currency, ids);
  const e: Expense = { id: 'x' + n++, date: '2027-01-01', what: 'thing', currency, amount, paidBy: ids[paidBy], shares: sh, receiptIds: [], createdAt: n, method: 'card', rate: null, charged: null, business: '', category: '' };
  t.expenses.push(e);
  return e;
}

/** Applying the transfers must bring everyone to zero. */
function settles(t: Trip) {
  const moves = settleUp(t);
  for (const tot of totalsByCurrency(t)) {
    const bal = { ...tot.net };
    for (const m of moves.filter((x) => x.currency === tot.currency)) {
      bal[m.from] += m.amount;
      bal[m.to] -= m.amount;
    }
    for (const v of Object.values(bal)) expect(Math.abs(v)).toBeLessThan(1e-9);
  }
  return moves;
}

describe('splitting', () => {
  it('knows currency decimals', () => {
    expect(minorDigits('BND')).toBe(2);
    expect(minorDigits('JPY')).toBe(0);
    expect(minorDigits('EUR')).toBe(2);
  });

  it('splits equally to the cent, adding up exactly', () => {
    const s = splitEqual(10, 'BND', ['a', 'b', 'c']);
    expect(Object.values(s).sort()).toEqual([3.33, 3.33, 3.34]);
    expect(splitEqual(1000, 'JPY', ['a', 'b', 'c'])).toEqual({ a: 334, b: 333, c: 333 });
  });

  it('treats shares as proportions and falls back to the payer', () => {
    const t = tripWith(['A', 'B']);
    const e = exp(t, 0, 90, 'BND', { 0: 1, 1: 2 });
    const [a, b] = t.travellers.map((x) => x.id);
    expect(owedMinor(e, [a, b])).toEqual({ [a]: 3000, [b]: 6000 });
    e.shares = {};
    expect(owedMinor(e, [a, b])).toEqual({ [a]: 9000 });
  });
});

describe('settle up', () => {
  it('two people: one payment', () => {
    const t = tripWith(['Ana', 'Ben']);
    exp(t, 0, 100, 'BND');
    exp(t, 1, 40, 'BND');
    const moves = settles(t);
    expect(moves).toEqual([{ from: t.travellers[1].id, to: t.travellers[0].id, amount: 30, currency: 'BND' }]);
  });

  it('settles in the base currency using card charges and cash rates', () => {
    const t = tripWith(['Ana', 'Ben']);
    const [f, z] = t.travellers.map((x) => x.id);
    t.rates.JPY = { base: 'BND', cash: 115 };
    exp(t, 0, 11000, 'JPY').charged = { base: 'BND', amount: 100 }; // card: BND 100 charged
    exp(t, 1, 11500, 'JPY').method = 'cash'; // trip cash rate: BND 100
    const own = exp(t, 1, 6000, 'JPY');
    own.method = 'cash';
    own.rate = { base: 'BND', perBase: 120 }; // its own rate: BND 50
    exp(t, 0, 20, 'BND');
    const totals = totalsByCurrency(t);
    expect(totals).toHaveLength(1);
    expect(totals[0].currency).toBe('BND');
    expect(totals[0].total).toBe(270);
    expect(totals[0].paid).toEqual({ [f]: 120, [z]: 150 });
    expect(settles(t)).toEqual([{ from: f, to: z, amount: 15, currency: 'BND' }]);
    // A card never uses a typed rate, only what was charged.
    expect(rateFor(t, { currency: 'JPY', amount: 11000, method: 'card', rate: { base: 'BND', perBase: 999 }, charged: { base: 'BND', amount: 100 } })).toBe(110);
    expect(summaryText(t)).toContain('1 BND = 115 JPY (cash)');
    expect(summaryText(t)).toContain('Card payments: the amount charged in BND');
  });

  it('a card payment without its charged amount waits, in its own currency', () => {
    const t = tripWith(['A', 'B']);
    t.rates.JPY = { base: 'BND', cash: 115 };
    exp(t, 0, 3000, 'JPY');
    expect(missingRates(t)).toEqual([{ currency: 'JPY', method: 'card', count: 1 }]);
    expect(totalsByCurrency(t).map((x) => x.currency)).toEqual(['JPY']);
  });

  it('ignores rates and charges recorded against an older base currency', () => {
    const t = tripWith(['A', 'B']);
    t.rates.JPY = { base: 'SGD', cash: 115 };
    const cash = exp(t, 0, 3000, 'JPY');
    cash.method = 'cash';
    exp(t, 0, 3000, 'JPY').charged = { base: 'SGD', amount: 27 };
    expect(rateFor(t, t.expenses[0])).toBe(0);
    expect(rateFor(t, t.expenses[1])).toBe(0);
    expect(missingRates(t)).toHaveLength(2);
  });

  it('totals by category in the base currency', () => {
    const t = tripWith(['A', 'B']);
    exp(t, 0, 30, 'BND').category = 'food';
    exp(t, 0, 20, 'BND').category = 'food';
    exp(t, 1, 70, 'BND').category = 'shopping';
    exp(t, 1, 5, 'BND');
    expect(totalsByCategory(t).map((c) => [c.name, c.emoji, c.total])).toEqual([
      ['Shopping', '🛍️', 70],
      ['Food & Drink', '🍜', 50],
      ['Other', '🧾', 5],
    ]);
  });

  it('without rates, keeps currencies apart rather than guessing', () => {
    const t = tripWith(['A', 'B']);
    exp(t, 0, 3000, 'JPY');
    exp(t, 1, 50, 'BND');
    const moves = settles(t);
    expect(moves.map((m) => [m.currency, m.amount]).sort()).toEqual([['BND', 25], ['JPY', 1500]]);
  });

  it('finds pairs that cancel out instead of chaining payments', () => {
    // A is owed 10 by C, B is owed 20 by D. Greedy largest-first would make 3 payments.
    const moves = settleMinor({ a: 10, b: 20, c: -10, d: -20 });
    expect(moves).toHaveLength(2);
    expect(moves).toContainEqual({ from: 'c', to: 'a', amount: 10 });
    expect(moves).toContainEqual({ from: 'd', to: 'b', amount: 20 });
    // Mixed amounts where greedy gives 4 but 3 is possible.
    expect(settleMinor({ a: 7, b: 5, c: -6, d: -6 })).toHaveLength(3);
    expect(settleMinor({ a: 8, b: 3, c: 2, d: -5, e: -8 })).toHaveLength(3);
  });

  it('six people, awkward amounts, settles exactly', () => {
    const t = tripWith(['A', 'B', 'C', 'D', 'E', 'F']);
    exp(t, 0, 100.01, 'BND');
    exp(t, 1, 33.33, 'BND');
    exp(t, 2, 7, 'BND', { 2: 1, 3: 1, 4: 1 });
    exp(t, 5, 12345, 'JPY', { 0: 2, 5: 1 });
    const moves = settles(t);
    expect(moves.filter((m) => m.currency === 'BND').length).toBeLessThanOrEqual(5);
    for (const m of moves) expect(m.amount).toBeGreaterThan(0);
  });

  it('everyone square means no payments', () => {
    const t = tripWith(['A', 'B']);
    exp(t, 0, 20, 'BND');
    exp(t, 1, 20, 'BND');
    expect(settleUp(t)).toEqual([]);
    expect(summaryText(t)).toContain('Everyone is square.');
  });

  it('demo trip: Ben pays Ana', () => {
    const t = normalizeTrip(demo);
    // Home currency BND. Metro EUR 12 cash at 0.69 = BND 17.39; dinner card BND 94.20; castle card BND 43.80.
    // Ana paid 61.19, share 77.70 → owes Ben BND 16.51.
    expect(settles(t)).toEqual([{ from: 'ana', to: 'ben', amount: 16.51, currency: 'BND' }]);
    expect(summaryText(t)).toContain('Ana pays Ben BND 16.51');
    expect(missingRates(t)).toEqual([]);
  });
});

describe('trip file', () => {
  it('keeps expenses with no "what for", and their new fields', () => {
    const t = tripWith(['A', 'B']);
    const e = exp(t, 0, 3000, 'JPY');
    e.what = '';
    e.business = 'Lawson';
    e.category = 'food';
    e.charged = { base: 'BND', amount: 27.5 };
    t.expenseCategories.push({ id: 'ski', name: 'Ski', emoji: '⛷️' });
    const back = normalizeTrip(JSON.parse(JSON.stringify(t)));
    expect(back.expenses).toHaveLength(1);
    expect(back.expenses[0]).toMatchObject({ what: '', business: 'Lawson', category: 'food', charged: { base: 'BND', amount: 27.5 } });
    expect(back.expenseCategories.at(-1)).toEqual({ id: 'ski', name: 'Ski', emoji: '⛷️' });
  });
});

describe('CSV', () => {
  it('has a column per traveller and escapes text', () => {
    const t = tripWith(['Ana', 'Ben']);
    const e = exp(t, 0, 10, 'BND');
    e.what = 'Lunch, "bifana"';
    exp(t, 1, 5, 'BND').what = '=HYPERLINK("x")';
    e.business = 'Tasca';
    e.category = 'food';
    const j = exp(t, 1, 1100, 'JPY');
    j.charged = { base: 'BND', amount: 10 };
    const csv = expensesCsv(t);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe(
      'Date,What for,Business,Category,Currency,Amount,Method,Rate (1 BND =),Amount BND,Paid by,Ana share BND,Ben share BND,Receipts',
    );
    expect(csv).toContain('"Lunch, ""bifana""",Tasca,Food & Drink,BND,10.00,card,1,10.00,Ana,5.00,5.00,0');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(lines).toHaveLength(4);
    expect(csv).toContain('JPY,1100,card,110,10.00,Ben,5.00,5.00,0');
  });
});

describe('currency of a new expense', () => {
  const t = (currencies: string[], spent: string[] = []) => ({
    baseCurrency: 'BND', currencies, expenses: spent.map((currency, i) => ({ currency, createdAt: i })),
  }) as unknown as Trip;
  it('is the trip’s local money, even after paying in the home currency', () => {
    expect(newExpenseCurrency(t(['BND', 'EUR']))).toBe('EUR');
    expect(newExpenseCurrency(t(['BND', 'EUR'], ['EUR', 'BND']))).toBe('EUR');
    expect(newExpenseCurrency(t(['BND', 'EUR', 'CHF'], ['CHF', 'BND']))).toBe('CHF');
    expect(newExpenseCurrency(t(['BND']))).toBe('BND');
  });
});

describe('rate from a cash exchange', () => {
  it('is foreign money per unit of home money, once both amounts are in', () => {
    expect(rateFromExchange(500, 56250)).toBe(112.5);
    expect(rateFromExchange(300, 207)).toBe(0.69);
    expect(rateFromExchange(700, 80000)).toBe(114.2857);
    expect(rateFromExchange(NaN, 100)).toBeNaN();
    expect(rateFromExchange(0, 100)).toBeNaN();
  });
});
