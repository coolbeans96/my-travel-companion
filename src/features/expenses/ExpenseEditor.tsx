import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Expense, PaymentMethod, Trip } from '../../model/schema';
import { fmtDate, isIsoDate, localToday, newId } from '../../model/util';
import { addAttachment, deleteAttachment, updateTrip } from '../../db/trips';
import { convert, fmtMoney, fromMinor, minorDigits, newExpenseCurrency, splitEqual, toMinor } from '../../logic/expenses';
import { ChoiceBox } from '../../ui/ChoiceBox';
import { confirmDialog, toast } from '../../ui/dialogs';
import { resizeImage } from '../../ui/image';
import { COMMON_CURRENCIES, isCurrency } from '../trips/fields';
import { AttachmentStrip } from '../bookings/Attachments';

/** Reads "12.50", "12,50" or "1,234.50". */
export function parseAmount(s: string): number {
  let t = s.replace(/[\s\u00a0']/g, '');
  if (!t) return NaN;
  if (t.includes(',') && t.includes('.')) t = t.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  else t = t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

const SAVING_PHOTO = 'Saving receipt…';

const fmtPlain = (n: number, cur: string) => (Number.isFinite(n) ? n.toFixed(minorDigits(cur)) : '');

/** `onDirty` hears whether the form holds anything not saved yet. */
export function ExpenseEditor({ trip, expense, onDone, onDirty }: { trip: Trip; expense: Expense | null; onDone: () => void; onDirty: (dirty: boolean) => void }) {
  const ids = trip.travellers.map((t) => t.id);
  const last = [...trip.expenses].sort((a, b) => b.createdAt - a.createdAt)[0];
  const today = localToday();
  const inTrip = trip.days.some((d) => d.date === today);

  const [what, setWhat] = useState(expense?.what ?? '');
  const [amount, setAmount] = useState(expense ? fmtPlain(expense.amount, expense.currency) : '');
  const [currency, setCurrency] = useState(expense?.currency ?? newExpenseCurrency(trip));
  const [date, setDate] = useState(expense?.date ?? (inTrip ? today : last?.date ?? trip.startDate));
  const [pickOther, setPickOther] = useState(!!date && !trip.days.some((d) => d.date === date));
  const [paidBy, setPaidBy] = useState(expense?.paidBy ?? last?.paidBy ?? ids[0]);
  const initialSharers = expense ? ids.filter((id) => (expense.shares[id] ?? 0) > 0) : ids;
  const wasEqual =
    !expense ||
    !initialSharers.length ||
    JSON.stringify(splitEqual(expense.amount, expense.currency, initialSharers)) ===
      JSON.stringify(Object.fromEntries(initialSharers.map((id) => [id, expense.shares[id]])));
  const [mode, setMode] = useState<'equal' | 'custom'>(wasEqual ? 'equal' : 'custom');
  const [sharers, setSharers] = useState<string[]>(initialSharers.length ? initialSharers : ids);
  const [custom, setCustom] = useState<Record<string, string>>(
    Object.fromEntries(ids.map((id) => [id, expense && (expense.shares[id] ?? 0) > 0 ? fmtPlain(expense.shares[id], expense.currency) : ''])),
  );
  const [method, setMethod] = useState<PaymentMethod>(expense?.method ?? last?.method ?? 'card');
  const base = trip.baseCurrency;
  const hadOwn = !!expense?.rate && expense.rate.base === base;
  const [ownRate, setOwnRate] = useState(hadOwn);
  const [ownRateStr, setOwnRateStr] = useState(hadOwn ? String(expense!.rate!.perBase) : '');
  // Trip-wide cash rates typed here, per currency, saved with the expense.
  const [tripRateStr, setTripRateStr] = useState<Record<string, string>>({});
  const hadCharge = !!expense?.charged && expense.charged.base === base;
  const [chargedStr, setChargedStr] = useState(hadCharge ? fmtPlain(expense!.charged!.amount, base) : '');
  const [business, setBusiness] = useState(expense?.business ?? '');
  const cats = trip.expenseCategories ?? [];
  const [category, setCategory] = useState(expense?.category ?? '');
  const [newCat, setNewCat] = useState<{ emoji: string; name: string } | null>(null);
  const businesses = [...new Set(trip.expenses.map((e) => e.business).filter(Boolean))].sort();
  const [receipts, setReceipts] = useState<string[]>(expense?.receiptIds ?? []);
  const added = useRef<string[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const first = useRef<HTMLInputElement>(null);
  /** Set while saving, so a second tap can't add the expense twice. */
  const saving = useRef(false);
  const now = JSON.stringify([
    what, amount, currency, date, paidBy, mode, sharers, custom, method, ownRate, ownRateStr, tripRateStr, chargedStr, business, category, newCat, receipts, busy,
  ]);
  const [atStart] = useState(now);
  useLayoutEffect(() => onDirty(now !== atStart), [now]);
  // Left without saving: receipts added here go too, also one still being stored.
  const gone = useRef(false);
  useEffect(() => () => {
    gone.current = true;
    for (const r of added.current) deleteAttachment(r);
  }, []);

  useEffect(() => {
    // Opening a card payment that still needs its charge: go straight to that box.
    const waiting = expense && expense.method === 'card' && expense.currency !== trip.baseCurrency && !hadCharge;
    const box = waiting ? document.getElementById('ex-charged') : null;
    if (box) {
      box.focus();
      box.scrollIntoView({ block: 'center' });
    } else {
      first.current?.focus();
      window.scrollTo({ top: 0 });
    }
  }, []);

  const amt = parseAmount(amount);
  const cur = currency.trim().toUpperCase();
  const curOk = isCurrency(cur);
  const customSum = ids.reduce((s, id) => s + (parseAmount(custom[id] || '') || 0), 0);
  const remaining = curOk && Number.isFinite(amt) ? fromMinor(toMinor(amt, cur) - toMinor(customSum, cur), cur) : NaN;
  const equalPreview = curOk && Number.isFinite(amt) && amt > 0 && sharers.length ? splitEqual(amt, cur, sharers) : null;

  const foreign = curOk && cur !== base;
  const stored = trip.rates?.[cur]?.base === base ? trip.rates[cur] : undefined;
  const tripRateText = tripRateStr[cur] ?? (stored?.cash ? String(stored.cash) : '');
  const tripRate = parseAmount(tripRateText);
  const ownRateNum = parseAmount(ownRateStr);
  const charged = parseAmount(chargedStr);
  const usingOwn = method === 'cash' && ownRate;
  const cashRate = usingOwn ? ownRateNum : tripRate;
  const okAmt = Number.isFinite(amt) && amt > 0;
  const inBase = !foreign || method === 'card' ? NaN : okAmt && cashRate > 0 ? convert(amt, cashRate, base) : NaN;
  // For a card, show the rate the bank gave, worked out from the charge.
  const cardRate = method === 'card' && okAmt && charged > 0 ? amt / charged : NaN;

  const save = async (ev: Event) => {
    ev.preventDefault();
    setErr('');
    if (!Number.isFinite(amt) || amt <= 0) return setErr('Enter the amount paid, e.g. 12.50.');
    if (!curOk) return setErr('Use a 3-letter currency code, like BND or JPY.');
    const rounded = fromMinor(toMinor(amt, cur), cur);
    let shares: Record<string, number>;
    if (mode === 'equal') {
      if (!sharers.length) return setErr('Tick at least one person to share it.');
      shares = splitEqual(rounded, cur, sharers);
    } else {
      shares = {};
      for (const id of ids) {
        const v = custom[id]?.trim() ? parseAmount(custom[id]) : 0;
        if (Number.isNaN(v)) return setErr(`Check the share for ${trip.travellers.find((t) => t.id === id)?.name}.`);
        if (v > 0) shares[id] = fromMinor(toMinor(v, cur), cur);
      }
      if (!Object.keys(shares).length) return setErr('Enter at least one share.');
      if (Math.round(remaining * 10 ** minorDigits(cur)) !== 0) {
        return setErr(`The shares add up to ${fmtMoney(customSum, cur)}, but the amount is ${fmtMoney(rounded, cur)}.`);
      }
    }
    if (foreign && method === 'cash') {
      if (usingOwn && !(ownRateNum > 0)) return setErr(`Enter the rate for this cash, e.g. 1 ${base} = 112.5 ${cur}.`);
      if (!usingOwn && tripRateText.trim() && !(tripRate > 0)) return setErr('Check the exchange rate: it should be a number like 112.5.');
    }
    if (foreign && method === 'card' && chargedStr.trim() && !(charged > 0)) {
      return setErr(`Check the amount charged to your card, e.g. 26.40 ${base}.`);
    }
    if (newCat && newCat.name.trim()) return setErr('Tap Add to save the new category first, or cancel it.');
    if (busy === SAVING_PHOTO) return setErr('The receipt photo is still being saved. Try again in a moment.');
    if (saving.current) return;
    saving.current = true;
    // On its way: Back needn't ask about it.
    onDirty(false);
    const isNew = !expense;
    const id = expense?.id ?? newId('e');
    const removed = [...(expense?.receiptIds ?? []), ...added.current].filter((r) => !receipts.includes(r));
    const kept = added.current;
    const write = updateTrip(trip.id, (t) => {
      // Save any trip-wide cash rate typed here (used by every cash payment in that currency).
      for (const [c, v] of Object.entries(tripRateStr)) {
        const n = parseAmount(v);
        if (c === base) continue;
        t.rates ??= {};
        if (n > 0) t.rates[c] = { base, cash: n };
        else if (!v.trim()) delete t.rates[c];
      }
      const data = {
        what: what.trim(), amount: rounded, currency: cur, date: isIsoDate(date) ? date : '', paidBy, shares, receiptIds: receipts,
        business: business.trim(),
        category: t.expenseCategories?.some((c) => c.id === category) ? category : '',
        method,
        rate: foreign && method === 'cash' && usingOwn ? { base, perBase: ownRateNum } : null,
        charged: foreign && method === 'card' && charged > 0 ? { base, amount: fromMinor(toMinor(charged, base), base) } : null,
      };
      const ex = t.expenses.find((x) => x.id === id);
      if (ex) Object.assign(ex, data);
      else t.expenses.push({ id, createdAt: Date.now(), ...data, receiptIds: [...receipts] });
      if (!t.currencies.includes(cur)) t.currencies.push(cur);
    });
    // From here its receipts belong to the expense, whatever happens to the form.
    added.current = [];
    try {
      await write;
    } catch (e) {
      added.current = kept;
      saving.current = false;
      onDirty(true);
      throw e;
    }
    for (const r of removed) await deleteAttachment(r);
    toast(isNew ? 'Expense added' : 'Expense saved');
    onDone();
  };

  const addCategory = async () => {
    if (!newCat) return;
    const name = newCat.name.trim();
    if (!name) return setErr('Give the new category a name.');
    const dup = cats.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (dup) {
      setCategory(dup.id);
      setNewCat(null);
      return;
    }
    const id = newId('cat');
    await updateTrip(trip.id, (t) => {
      t.expenseCategories ??= [];
      t.expenseCategories.push({ id, name: name.slice(0, 40), emoji: newCat.emoji.trim().slice(0, 8) || '🏷️' });
    });
    setErr('');
    setCategory(id);
    setNewCat(null);
  };

  const remove = async () => {
    if (!expense) return;
    const ok = await confirmDialog('Delete this expense?', <p>“{expense.what || expense.business || cats.find((c) => c.id === expense.category)?.name || 'Expense'}”, {fmtMoney(expense.amount, expense.currency)}, will be removed and the balances recalculated.</p>, 'Delete expense', true);
    if (!ok) return;
    await updateTrip(trip.id, (t) => {
      t.expenses = t.expenses.filter((x) => x.id !== expense.id);
    });
    for (const r of new Set([...expense.receiptIds, ...added.current])) await deleteAttachment(r);
    toast('Expense deleted');
    onDone();
  };

  const addReceipt = async (ev: Event) => {
    const input = ev.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])].filter((f) => f.type.startsWith('image/'));
    input.value = '';
    if (!files.length) return;
    setBusy(SAVING_PHOTO);
    try {
      for (const f of files) {
        const small = await resizeImage(f, 1800, 0.8);
        const a = await addAttachment(trip.id, small, f.name || 'receipt.jpg');
        if (gone.current) return void deleteAttachment(a.id);
        added.current.push(a.id);
        setReceipts((r) => [...r, a.id]);
      }
      setBusy('');
    } catch (e) {
      console.error(e);
      setBusy('Couldn’t save that photo. Your phone may be low on storage.');
    }
  };

  const dayOptions = trip.days.map((d, i) => ({ v: d.date, l: `Day ${i + 1} · ${fmtDate(d.date)}` }));

  return (
    <form class="editor ex-form" onSubmit={save} noValidate aria-labelledby="exf-h">
      <div class="dayhead">
        <h2 class="sec" id="exf-h" style="margin:0">{expense ? 'Edit expense' : 'Add expense'}</h2>
        <button type="button" class="ghost" onClick={onDone}>Cancel</button>
      </div>

      <div class="row2">
        <div class="field">
          <label for="ex-amt">Amount</label>
          <input id="ex-amt" ref={first} class="big" type="text" inputMode="decimal" autocomplete="off" placeholder="0.00" value={amount} onInput={(e) => setAmount(e.currentTarget.value)} />
        </div>
        <div class="field">
          <label for="ex-cur">Currency</label>
          <ChoiceBox id="ex-cur" label="Currency" class="big" options={[...new Set([...trip.currencies, ...COMMON_CURRENCIES])]} maxLength={3} autoCapitalize="characters" value={currency} onChange={(v) => setCurrency(v.toUpperCase())} />
        </div>
      </div>
      {trip.currencies.length > 1 && (
        <div class="chips" role="group" aria-label="Quick currency">
          {trip.currencies.map((c) => (
            <button type="button" key={c} class="chip" aria-pressed={cur === c} onClick={() => setCurrency(c)}>{c}</button>
          ))}
        </div>
      )}

      <fieldset>
        <legend>Category</legend>
        <div class="chips" role="group" aria-label="Category">
          {cats.map((c) => (
            <button type="button" key={c.id} class="chip cat" aria-pressed={category === c.id} onClick={() => setCategory(category === c.id ? '' : c.id)}>
              <span aria-hidden="true">{c.emoji}</span> {c.name}
            </button>
          ))}
          {!newCat && (
            <button type="button" class="chip add" onClick={() => setNewCat({ emoji: '', name: '' })}>+ New category</button>
          )}
        </div>
        {newCat && (
          <div class="newcat">
            <div class="row-nc">
              <input
                type="text"
                aria-label="Emoji for the new category"
                class="emoji-in"
                placeholder="🙂"
                value={newCat.emoji}
                onInput={(e) => setNewCat({ ...newCat, emoji: e.currentTarget.value })}
              />
              <input
                type="text"
                aria-label="Name of the new category"
                placeholder="e.g. Hotel, Gifts, Ski"
                maxLength={40}
                value={newCat.name}
                onInput={(e) => setNewCat({ ...newCat, name: e.currentTarget.value })}
              />
            </div>
            <div class="chips" role="group" aria-label="Suggested emojis">
              {['🏨', '🎁', '⛷️', '☕', '🍺', '💊', '📱', '🎢', '⛽', '🧺', '💇', '🙏'].map((em) => (
                <button type="button" key={em} class="chip emo" aria-label={`Use ${em}`} aria-pressed={newCat.emoji === em} onClick={() => setNewCat({ ...newCat, emoji: em })}>
                  {em}
                </button>
              ))}
            </div>
            <div class="btnrow">
              <button type="button" class="btn" onClick={addCategory}>Add</button>
              <button type="button" class="link" onClick={() => setNewCat(null)}>Cancel</button>
            </div>
          </div>
        )}
      </fieldset>

      {/* Older expenses have a "What for": it stays editable there. New ones use the category and a note. */}
      {expense?.what && (
        <div class="field">
          <label for="ex-what">What for</label>
          <input id="ex-what" type="text" value={what} onInput={(e) => setWhat(e.currentTarget.value)} />
        </div>
      )}

      <div class="field">
        <label for="ex-biz">Note</label>
        <ChoiceBox id="ex-biz" label="Note" options={businesses} maxLength={80} placeholder="e.g. Time Out Market, metro cards" value={business} onChange={setBusiness} />
      </div>

      <fieldset>
        <legend>Payment method</legend>
        <div class="seg" role="radiogroup" aria-label="Payment method">
          {(['cash', 'card'] as const).map((m) => (
            <button type="button" role="radio" key={m} aria-checked={method === m} onClick={() => setMethod(m)}>
              {m === 'cash' ? '💵 Cash' : '💳 Card'}
            </button>
          ))}
        </div>

        {curOk && !foreign && (
          <p class="hint">
            Paid in {base}, so there’s nothing to convert.
            {trip.currencies.length > 1 &&
              (method === 'card'
                ? ` For a card payment in ${trip.currencies.filter((c) => c !== base).join(' or ')}, pick that currency above and a box for the amount charged to your card in ${base} appears here.`
                : ` For cash in ${trip.currencies.filter((c) => c !== base).join(' or ')}, pick that currency above to enter the exchange rate.`)}
          </p>
        )}

        {foreign && method === 'card' && (
          <div class="rate">
            <div class="field">
              <label for="ex-charged">Amount charged to my card in {base}</label>
              <div class="rate-in">
                <span>{base}</span>
                <input
                  id="ex-charged"
                  type="text"
                  inputMode="decimal"
                  placeholder="from your bank app"
                  value={chargedStr}
                  onInput={(e) => setChargedStr(e.currentTarget.value)}
                />
              </div>
              <p class="hint">
                Check your bank app or SMS alert. {!chargedStr.trim() && 'You can leave it empty and add it when the charge shows up.'}
              </p>
            </div>
            <p class="conv" aria-live="polite">
              {Number.isFinite(cardRate) ? <>Your bank’s rate: 1 {base} = {+cardRate.toPrecision(6)} {cur}</> : `Settles in ${base} once the charge is entered.`}
            </p>
          </div>
        )}

        {foreign && method === 'cash' && (
          <div class="rate">
            <label class="switch">
              <input type="checkbox" role="switch" checked={ownRate} onChange={(e) => setOwnRate(e.currentTarget.checked)} />
              <span>Enter the exchange rate for this cash</span>
            </label>
            {usingOwn ? (
              <div class="field">
                <label for="ex-own">Rate for this payment only</label>
                <div class="rate-in">
                  <span>1 {base} =</span>
                  <input id="ex-own" type="text" inputMode="decimal" placeholder="e.g. 112.5" value={ownRateStr} onInput={(e) => setOwnRateStr(e.currentTarget.value)} />
                  <span>{cur}</span>
                </div>
                <p class="hint">Use the rate you got when you changed this cash.</p>
              </div>
            ) : (
              <div class="field">
                <label for="ex-trate">Cash rate for {cur}</label>
                <div class="rate-in">
                  <span>1 {base} =</span>
                  <input
                    id="ex-trate"
                    type="text"
                    inputMode="decimal"
                    placeholder="money changer rate"
                    value={tripRateText}
                    onInput={(e) => setTripRateStr({ ...tripRateStr, [cur]: e.currentTarget.value })}
                  />
                  <span>{cur}</span>
                </div>
                <p class="hint">
                  Used for all cash payments in {cur} that don’t have their own rate.{!tripRateText.trim() && ' You can add it later.'}
                </p>
              </div>
            )}
            <p class="conv" aria-live="polite">
              {Number.isFinite(inBase) ? <>≈ <b>{fmtMoney(inBase, base)}</b></> : `Settles in ${base} once a rate is set.`}
            </p>
          </div>
        )}
      </fieldset>

      <div class="field">
        <label for="ex-date">Day</label>
        <select
          id="ex-date"
          value={pickOther ? '__other' : date}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setPickOther(v === '__other');
            if (v !== '__other') setDate(v);
          }}
        >
          {dayOptions.map((d) => <option key={d.v} value={d.v}>{d.l}{d.v === today ? ' (today)' : ''}</option>)}
          <option value="__other">Before or after the trip…</option>
          <option value="">No date</option>
        </select>
        {pickOther && <input type="date" aria-label="Date" style="margin-top:8px" value={date} onInput={(e) => setDate(e.currentTarget.value)} />}
      </div>

      <fieldset>
        <legend>Paid by</legend>
        <div class="chips">
          {trip.travellers.map((p) => (
            <label class="chip" key={p.id}>
              <input type="radio" name="ex-paid" checked={paidBy === p.id} onChange={() => setPaidBy(p.id)} />
              {p.name}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Shared by</legend>
        <div class="seg" role="radiogroup" aria-label="How to split">
          <button type="button" role="radio" aria-checked={mode === 'equal'} onClick={() => setMode('equal')}>Equally</button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'custom'}
            onClick={() => {
              if (mode === 'equal' && equalPreview) setCustom(Object.fromEntries(ids.map((id) => [id, equalPreview[id] ? fmtPlain(equalPreview[id], cur) : ''])));
              setMode('custom');
            }}
          >
            Different amounts
          </button>
        </div>
        {mode === 'equal' ? (
          <>
            <div class="chips">
              {trip.travellers.map((p) => (
                <label class="chip" key={p.id}>
                  <input type="checkbox" checked={sharers.includes(p.id)} onChange={(e) => setSharers(e.currentTarget.checked ? ids.filter((i) => i === p.id || sharers.includes(i)) : sharers.filter((x) => x !== p.id))} />
                  {p.name}
                  {equalPreview?.[p.id] !== undefined && <small> {fmtMoney(equalPreview[p.id], cur)}</small>}
                </label>
              ))}
            </div>
            {trip.travellers.length > 1 && (
              <div class="btnrow" style="margin-top:6px">
                <button type="button" class="link" onClick={() => setSharers(ids)}>Everyone</button>
                <button type="button" class="link" onClick={() => setSharers([paidBy])}>Only the payer</button>
              </div>
            )}
          </>
        ) : (
          <div class="ex-custom">
            {trip.travellers.map((p) => (
              <div class="field" key={p.id}>
                <label for={'exs-' + p.id}>{p.name}</label>
                <input id={'exs-' + p.id} type="text" inputMode="decimal" placeholder="0" value={custom[p.id]} onInput={(e) => setCustom({ ...custom, [p.id]: e.currentTarget.value })} />
              </div>
            ))}
            <p class={`hint ${Number.isFinite(remaining) && remaining !== 0 ? 'warn' : ''}`} aria-live="polite">
              {!Number.isFinite(remaining) ? 'Enter the amount first.' : remaining === 0 ? 'Shares add up to the amount. ✓' : remaining > 0 ? `${fmtMoney(remaining, cur)} still to assign.` : `${fmtMoney(-remaining, cur)} too much.`}
            </p>
          </div>
        )}
      </fieldset>

      <div class="field">
        <label for="ex-rc">Receipt photo</label>
        <input id="ex-rc" type="file" accept="image/*" onChange={addReceipt} />
        <p class="hint" aria-live="polite">{busy || 'Optional. Stored on this phone only.'}</p>
        {receipts.length > 0 && (
          <>
            <AttachmentStrip ids={receipts} caption={what || 'Receipt'} />
            <div class="btnrow">
              {receipts.map((r, i) => (
                <button type="button" class="link" key={r} onClick={() => setReceipts(receipts.filter((x) => x !== r))}>Remove receipt {receipts.length > 1 ? i + 1 : ''}</button>
              ))}
            </div>
          </>
        )}
      </div>

      <div class="btnrow sticky-save">
        <p class="err" role="alert" style="flex-basis:100%;margin:0">{err}</p>
        <button class="primary" type="submit">{expense ? 'Save' : 'Add expense'}</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        {expense && <button class="danger" type="button" onClick={remove} style="margin-left:auto">Delete</button>}
      </div>
    </form>
  );
}
