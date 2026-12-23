import { useState } from 'preact/hooks';
import type { Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { fmtMoney, rateFromExchange, totalsByCategory } from '../../logic/expenses';
import { confirmDialog, toast } from '../../ui/dialogs';
import { parseAmount } from './ExpenseEditor';

/** Trip-wide cash rate for each foreign currency. Card payments carry their own charged amount. */
export function RatesBox({ trip }: { trip: Trip }) {
  const base = trip.baseCurrency;
  const curs = [...new Set([...trip.currencies, ...trip.expenses.map((e) => e.currency)])].filter((c) => c !== base);
  const current = (c: string) => {
    const r = trip.rates?.[c];
    return r && r.base === base && r.cash ? String(r.cash) : '';
  };
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  /** Working a rate out from an exchange: what was handed over and received. */
  const [swap, setSwap] = useState<{ cur: string; gave: string; got: string } | null>(null);
  if (!curs.length) return null;
  const dirty = Object.keys(draft).length > 0;

  const typeSwap = (next: { cur: string; gave: string; got: string }) => {
    setSwap(next);
    const r = rateFromExchange(parseAmount(next.gave), parseAmount(next.got));
    if (r > 0) setDraft({ ...draft, [next.cur]: String(r) });
  };

  const save = async (e: Event) => {
    e.preventDefault();
    for (const [c, v] of Object.entries(draft)) {
      if (v.trim() && !(parseAmount(v) > 0)) return setErr(`Check the ${c} rate: it should be a number like 112.5.`);
    }
    setErr('');
    await updateTrip(trip.id, (t) => {
      t.rates ??= {};
      for (const [c, v] of Object.entries(draft)) {
        if (v.trim()) t.rates[c] = { base, cash: parseAmount(v) };
        else delete t.rates[c];
      }
    });
    setDraft({});
    setSwap(null);
    toast('Cash rates saved; balances updated');
  };

  return (
    <form class="box rates" onSubmit={save} aria-labelledby="rt-h">
      <h3 id="rt-h">💵 Cash exchange rates</h3>
      <p class="hint">The rate you got at the money changer. Card payments use the amount charged to your card instead.</p>
      {curs.map((c) => (
        <div class="rate-cur" key={c}>
          <div class="rate-in rate-row">
            <span>1 {base} =</span>
            <input
              type="text"
              inputMode="decimal"
              aria-label={`Cash rate: ${c} per 1 ${base}`}
              placeholder="not set"
              value={draft[c] ?? current(c)}
              onInput={(e) => setDraft({ ...draft, [c]: e.currentTarget.value })}
            />
            <span>{c}</span>
          </div>
          {swap?.cur === c ? (
            <div class="rate-swap">
              <div class="rate-in rate-row">
                <label for={`sw-gave-${c}`}>I gave</label>
                <input id={`sw-gave-${c}`} type="text" inputMode="decimal" value={swap.gave} onInput={(e) => typeSwap({ ...swap, gave: e.currentTarget.value })} />
                <span>{base}</span>
              </div>
              <div class="rate-in rate-row">
                <label for={`sw-got-${c}`}>I got</label>
                <input id={`sw-got-${c}`} type="text" inputMode="decimal" value={swap.got} onInput={(e) => typeSwap({ ...swap, got: e.currentTarget.value })} />
                <span>{c}</span>
              </div>
              <p class="hint">This fills in the rate above. Exchanged more than once? Enter the totals.</p>
            </div>
          ) : (
            <button type="button" class="link" onClick={() => setSwap({ cur: c, gave: '', got: '' })} aria-label={`Work out the ${c} rate from an exchange`}>Work it out from an exchange</button>
          )}
        </div>
      ))}
      <p class="err" role="alert">{err}</p>
      {dirty && (
        <div class="btnrow">
          <button class="primary" type="submit">Save rates</button>
          <button class="ghost" type="button" onClick={() => { setDraft({}); setSwap(null); setErr(''); }}>Cancel</button>
        </div>
      )}
      <p class="hint">Cash entered with its own rate keeps it. Add other currencies in Settings.</p>
    </form>
  );
}

/** Spending per category, and a place to rename, re-emoji or remove categories. */
export function CategoriesBox({ trip }: { trip: Trip }) {
  const [managing, setManaging] = useState(false);
  const [draft, setDraft] = useState<Record<string, { name: string; emoji: string }>>({});
  const base = trip.baseCurrency;
  const totals = totalsByCategory(trip);
  const grand = totals.reduce((s, c) => s + c.total, 0);
  const cats = trip.expenseCategories ?? [];

  const save = async () => {
    for (const [, d] of Object.entries(draft)) if (!d.name.trim()) return toast('A category needs a name');
    await updateTrip(trip.id, (t) => {
      for (const c of t.expenseCategories ?? []) {
        const d = draft[c.id];
        if (d) {
          c.name = d.name.trim().slice(0, 40);
          c.emoji = d.emoji.trim().slice(0, 8) || '🏷️';
        }
      }
    });
    setDraft({});
    setManaging(false);
    toast('Categories saved');
  };

  const remove = async (id: string) => {
    const c = cats.find((x) => x.id === id);
    const used = trip.expenses.filter((e) => e.category === id).length;
    const ok = await confirmDialog(
      `Remove “${c?.name}”?`,
      <p>{used ? `${used} expense${used === 1 ? '' : 's'} will move to Other. ` : ''}You can add it again later.</p>,
      'Remove category',
      true,
    );
    if (!ok) return;
    await updateTrip(trip.id, (t) => {
      t.expenseCategories = (t.expenseCategories ?? []).filter((x) => x.id !== id);
      for (const e of t.expenses) if (e.category === id) e.category = '';
    });
  };

  return (
    <div class="box cats" aria-labelledby="cat-h">
      <h3 id="cat-h">By category</h3>
      {!managing ? (
        <>
          {totals.length ? (
            <ul class="catbars">
              {totals.map((c) => (
                <li key={c.id || 'other'}>
                  <span class="cn"><span aria-hidden="true">{c.emoji}</span> {c.name}</span>
                  <span class="amt">{fmtMoney(c.total, base)}</span>
                  <span class="bar" aria-hidden="true"><span style={{ width: `${grand ? (c.total / grand) * 100 : 0}%` }} /></span>
                </li>
              ))}
            </ul>
          ) : (
            <p class="hint">Totals appear here once expenses are in {base}.</p>
          )}
          <button type="button" class="link" onClick={() => setManaging(true)}>Edit categories</button>
        </>
      ) : (
        <>
          <ul class="catedit">
            {cats.map((c) => {
              const d = draft[c.id] ?? { name: c.name, emoji: c.emoji };
              return (
                <li key={c.id}>
                  <input class="emoji-in" type="text" aria-label={`Emoji for ${c.name}`} value={d.emoji} onInput={(e) => setDraft({ ...draft, [c.id]: { ...d, emoji: e.currentTarget.value } })} />
                  <input type="text" aria-label={`Name for ${c.name}`} maxLength={40} value={d.name} onInput={(e) => setDraft({ ...draft, [c.id]: { ...d, name: e.currentTarget.value } })} />
                  <button type="button" class="x" aria-label={`Remove ${c.name}`} onClick={() => remove(c.id)}>×</button>
                </li>
              );
            })}
          </ul>
          <p class="hint">Add new categories from the expense form with “+ New category”.</p>
          <div class="btnrow">
            <button type="button" class="primary" onClick={save}>Done</button>
            <button type="button" class="ghost" onClick={() => { setDraft({}); setManaging(false); }}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
