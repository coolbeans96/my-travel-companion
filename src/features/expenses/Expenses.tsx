import { useRef } from 'preact/hooks';
import type { Expense, Trip } from '../../model/schema';
import { slugify } from '../../model/util';
import {
  dayLabel, expensesCsv, fmtMoney, fromMinor, missingRates, settleUp, sortExpenses, spentByCurrency, summaryText, toBaseMinor, totalsByCurrency,
} from '../../logic/expenses';
import { toast } from '../../ui/dialogs';
import { downloadText } from '../../ui/files';
import { ExpenseEditor } from './ExpenseEditor';
import { tripHref } from '../../router';
import { useFormPage } from '../../ui/useFormPage';
import { PageHead } from '../../ui/PageHead';
import { CategoriesBox, RatesBox } from './Panels';

/** `sub` is the id of the expense being edited, or 'new'. The form has its own address: see useFormPage. */
export function Expenses({ trip, sub = '' }: { trip: Trip; sub?: string }) {
  // The expense as it was when the form opened: it stays open if someone else deletes it meanwhile.
  const held = useRef<Expense | null>(null);
  if (held.current?.id !== sub) held.current = trip.expenses.find((e) => e.id === sub) ?? null;
  const editing = sub === 'new' ? 'new' : held.current;
  const page = useFormPage({ open: editing ? sub : '', home: tripHref(trip.id, 'expenses'), what: 'this expense' });
  const edit = (id: string) => page.enter(tripHref(trip.id, 'expenses', id));

  if (editing) {
    return (
      <ExpenseEditor
        key={sub}
        trip={trip}
        expense={editing === 'new' ? null : editing}
        onDone={page.close}
        onDirty={page.onDirty}
      />
    );
  }

  const totals = totalsByCurrency(trip);
  const missing = missingRates(trip);
  const spent = spentByCurrency(trip);
  const moves = settleUp(trip);
  const name = (id: string) => trip.travellers.find((t) => t.id === id)?.name ?? '(removed)';
  const list = sortExpenses(trip.expenses);
  const groups: [string, Expense[]][] = [];
  for (const e of list) {
    const last = groups[groups.length - 1];
    if (last && last[0] === e.date) last[1].push(e);
    else groups.push([e.date, [e]]);
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summaryText(trip));
      toast('Summary copied: paste it into your group chat');
    } catch {
      toast('Copy isn’t allowed here');
    }
  };
  const csv = () => {
    downloadText('\ufeff' + expensesCsv(trip), `${slugify(trip.name) || 'trip'}-expenses.csv`, 'text/csv');
    toast('CSV downloaded');
  };

  return (
    <section aria-labelledby="ex-h">
      <PageHead
        tab="expenses"
        id="ex-h"
        title="Expenses"
        fact={totals.length ? `${totals.map((t) => fmtMoney(t.total, t.currency)).join(' + ')} spent` : 'Nothing spent yet'}
        action={<button type="button" class="primary" aria-label="Add expense" onClick={() => edit('new')}>Add</button>}
      />

      {!list.length ? (
        <div class="placeholder">
          <p>No expenses yet. Add one each time someone pays for the group, and the app works out who owes whom.</p>
          <button type="button" class="primary" onClick={() => edit('new')}>Add the first expense</button>
        </div>
      ) : (
        <div class="ex-layout">
          <div class="ex-side">
            <div class="box settle" aria-labelledby="st-h">
              <h3 id="st-h">Settle up</h3>
              {!moves.length ? (
                <p class="square">Everyone is square. 🎉</p>
              ) : (
                <ul class="moves">
                  {moves.map((m, i) => (
                    <li key={i}>
                      <span><b>{name(m.from)}</b> pays <b>{name(m.to)}</b></span>
                      <span class="amt">{fmtMoney(m.amount, m.currency)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {missing.length > 0 && (
                <div class="hint warn">
                  <p style="margin:0 0 4px">Not in {trip.baseCurrency} yet, so settled in their own currency for now:</p>
                  <ul style="margin:0;padding-left:18px">
                    {missing.map((m) => (
                      <li key={m.currency + m.method}>
                        {m.count} {m.currency} {m.method} payment{m.count === 1 ? '' : 's'}:{' '}
                        {m.method === 'card' ? 'tap each one and add the amount charged to your card' : 'add a cash rate below'}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div class="btnrow">
                <button type="button" class="btn" onClick={copy}>Copy summary</button>
                <button type="button" class="btn" onClick={csv}>Download CSV</button>
              </div>
            </div>

            {totals.map((t) => (
              <div class="box" key={t.currency}>
                <h3>
                  {t.currency === trip.baseCurrency ? 'Total' : `Not yet converted: ${t.currency}`} · {fmtMoney(t.total, t.currency)}
                </h3>
                {t.currency === trip.baseCurrency && spent.length > 1 && (
                  <p class="hint">Spent {spent.map((s) => fmtMoney(s.total, s.currency)).join(' + ')}</p>
                )}
                <table class="ex-tot">
                  <caption class="sr-only">Spending in {t.currency}</caption>
                  <thead>
                    <tr><th scope="col">Who</th><th scope="col">Paid</th><th scope="col">Share</th><th scope="col">Balance</th></tr>
                  </thead>
                  <tbody>
                    {trip.travellers.map((p) => {
                      const net = t.net[p.id] ?? 0;
                      return (
                        <tr key={p.id}>
                          <th scope="row">{p.name}</th>
                          <td>{fmtMoney(t.paid[p.id] ?? 0, t.currency)}</td>
                          <td>{fmtMoney(t.share[p.id] ?? 0, t.currency)}</td>
                          <td class={net > 0 ? 'pos' : net < 0 ? 'neg' : ''}>
                            {net > 0 ? 'gets ' : net < 0 ? 'owes ' : ''}{fmtMoney(Math.abs(net), t.currency)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}

            <CategoriesBox trip={trip} />
          </div>

          <div class="ex-list">
            {groups.map(([date, items]) => (
              <section key={date || 'none'} aria-label={dayLabel(trip, date)}>
                <h3 class="ex-day">{dayLabel(trip, date)}</h3>
                <ul class="ex-items">
                  {items.map((e) => {
                    const people = Object.keys(e.shares).filter((k) => e.shares[k] > 0);
                    const forWhom =
                      people.length === trip.travellers.length ? 'everyone' : people.length ? people.map(name).join(', ') : name(e.paidBy);
                    const cat = trip.expenseCategories?.find((c) => c.id === e.category);
                    const inBase = toBaseMinor(trip, e);
                    const title = e.what || e.business || cat?.name || 'Expense';
                    return (
                      <li key={e.id}>
                        <button type="button" class="ex-row" onClick={() => edit(e.id)} aria-label={`Edit ${title}, ${fmtMoney(e.amount, e.currency)}`}>
                          <span class="cat-ic" aria-hidden="true" title={cat?.name}>{cat?.emoji ?? '🧾'}</span>
                          <span class="what">
                            {title}
                            {e.receiptIds.length > 0 && <span class="rc" title="Has a receipt"> 📎</span>}
                            {e.business && e.what && <small class="biz">{e.business}</small>}
                            <small>{e.method === 'cash' ? '💵' : '💳'} {name(e.paidBy)} paid · for {forWhom}</small>
                          </span>
                          <span class="amt">
                            {fmtMoney(e.amount, e.currency)}
                            {e.currency !== trip.baseCurrency && (
                              inBase !== null ? (
                                <small>{`${e.method === 'card' ? '' : '≈ '}${fmtMoney(fromMinor(inBase, trip.baseCurrency), trip.baseCurrency)}`}</small>
                              ) : (
                                <small class="need">{e.method === 'card' ? `+ Add ${trip.baseCurrency} charged` : 'No rate yet'}</small>
                              )
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
          <div class="ex-rates"><RatesBox trip={trip} /></div>
        </div>
      )}
    </section>
  );
}
