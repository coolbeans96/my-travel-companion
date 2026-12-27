import { TabOrderPanel } from '../trip/TabOrderPanel';
import { useEffect, useRef, useState } from 'preact/hooks';
import { MAX_TRAVELLERS, type Trip } from '../../model/schema';
import { daysBetween, fmtDate, isIsoDate } from '../../model/util';
import { daysLostByResize, resizeDays, travellerInUse } from '../../model/factory';
import { updateTrip } from '../../db/trips';
import { applyPeople, blockedRemovals, fieldNow } from '../../logic/formMerge';
import { ChoiceBox } from '../../ui/ChoiceBox';
import { ask, confirmDialog, toast } from '../../ui/dialogs';
import { go, tripHref } from '../../router';
import { COMMON_CURRENCIES, CurrencyChips, TravellersEditor, isCurrency, type TravellerDraft } from './fields';
import { duplicateTrip, exportTrip, removeTrip } from './actions';
import { tripToText } from '../../logic/textCopy';
import { exportFileName } from '../../db/files';
import { shareOrDownload } from '../../ui/files';
import { CoverPicker } from './CoverPicker';
import { SharePanel } from '../share/SharePanel';
import { PageHead } from '../../ui/PageHead';
import { useLive } from '../../db/live';
import { getShare } from '../../sync/state';

const draftsOf = (t: Trip): TravellerDraft[] => t.travellers.map((x) => ({ id: x.id, name: x.name, short: x.short }));

export function TripSettings({ trip }: { trip: Trip }) {
  const [name, setName] = useState(trip.name);
  const [subtitle, setSubtitle] = useState(trip.subtitle);
  const [startIn, setStart] = useState(trip.startDate);
  const [endIn, setEnd] = useState(trip.endDate);
  const [curIn, setCur] = useState(trip.baseCurrency);
  const [others, setOthers] = useState(trip.currencies.filter((c) => c !== trip.baseCurrency).join(', '));
  const [people, setPeople] = useState(draftsOf(trip));
  const [err, setErr] = useState('');
  const share = useLive(async () => (await getShare(trip.id)) ?? null, [trip.id]);

  // The trip as it was when the form was filled in, to tell my changes from others' on saving.
  const [opened, setOpened] = useState(trip);
  const fill = (t: Trip) => {
    setOpened(t);
    setName(t.name);
    setSubtitle(t.subtitle);
    setStart(t.startDate);
    setEnd(t.endDate);
    setCur(t.baseCurrency);
    setOthers(t.currencies.filter((c) => c !== t.baseCurrency).join(', '));
    setPeople(draftsOf(t));
    setErr('');
  };
  // Reset the form when switching trips.
  useEffect(() => fill(trip), [trip.id]);

  const onRemove = (i: number) => {
    const id = people[i].id;
    const why = id ? travellerInUse(trip, id) : '';
    if (why) {
      ask(`Can’t remove ${people[i].name}`, <p>{why}</p>, [{ label: 'OK', value: true }]);
      return false;
    }
    return true;
  };

  // Currency chips save at once (the rest of the form waits for Save settings).
  const saveCurrencies = async (v: string) => {
    const want = v.split(/[\s,]+/).map((c) => c.trim().toUpperCase()).filter(isCurrency);
    const used = [...new Set(trip.expenses.map((x) => x.currency))].filter((c) => c !== trip.baseCurrency);
    const kept = used.filter((c) => !want.includes(c));
    const next = [...want, ...kept];
    setOthers(next.join(', '));
    await updateTrip(trip.id, (t) => {
      t.currencies = [...new Set([t.baseCurrency, ...next])];
    });
    toast(kept.length ? `${kept.join(', ')} kept: expenses use it` : 'Trip currencies saved');
  };

  // A double tap must not save (and add people) twice.
  const busy = useRef(false);
  const onSubmit = async (e: Event) => {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    try { await save(); } finally { busy.current = false; }
  };

  const save = async () => {
    setErr('');
    const ppl = people.filter((p) => p.name.trim());
    if (!name.trim()) return setErr('Give the trip a name.');
    // Fields I didn't touch keep their newest value.
    const start = fieldNow(opened.startDate, startIn, trip.startDate);
    const end = fieldNow(opened.endDate, endIn, trip.endDate);
    const cur = fieldNow(opened.baseCurrency, curIn, trip.baseCurrency);
    if (!isIsoDate(start) || !isIsoDate(end) || end < start) return setErr('Check the dates: the last day must be on or after the first.');
    if (daysBetween(start, end) >= 120) return setErr('Trips can be at most 120 days long.');
    if (!isCurrency(cur)) return setErr('Use a 3-letter currency code, like BND.');
    const extra = others.split(/[\s,]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
    if (extra.some((c) => !isCurrency(c))) return setErr('Trip currencies must be 3-letter codes.');
    if (!ppl.length) return setErr('Add at least one traveller.');
    const blocked = blockedRemovals(draftsOf(opened), ppl, trip);
    if (blocked.length) {
      const back = draftsOf({ ...trip, travellers: blocked });
      const inForm = new Set(people.map((p) => p.id));
      setPeople([...people.map((p) => back.find((b) => b.id === p.id) ?? p), ...back.filter((b) => !inForm.has(b.id))]);
      return setErr(`${blocked.map((b) => b.name).join(', ')} can’t be removed: they’re on an expense.`);
    }
    if (applyPeople(trip, draftsOf(opened), ppl).travellers.length > MAX_TRAVELLERS) {
      return setErr(`A trip can have at most ${MAX_TRAVELLERS} travellers, counting people others just added.`);
    }

    if (start !== trip.startDate || end !== trip.endDate) {
      const lost = daysLostByResize(trip, start, end);
      if (lost.length) {
        const ok = await confirmDialog(
          'Remove days with plans?',
          <p>
            The new dates drop {lost.length} day{lost.length === 1 ? '' : 's'} that have plans:{' '}
            {lost.map((d) => fmtDate(d.date)).join(', ')}. Their stops and tips will be deleted.
          </p>,
          'Remove them',
          true,
        );
        if (!ok) return;
      }
    }

    const newBase = cur.toUpperCase();
    if (newBase !== trip.baseCurrency) {
      const charged = trip.expenses.filter((e) => e.charged).length;
      const rated = Object.keys(trip.rates ?? {}).length + trip.expenses.filter((e) => e.rate).length;
      if (charged || rated) {
        const ok = await confirmDialog(
          `Change home currency to ${newBase}?`,
          <p>
            Card charges and cash rates were entered in {trip.baseCurrency}
            {charged ? ` (${charged} card charge${charged === 1 ? '' : 's'})` : ''}. They won’t apply in {newBase}: you’d enter them again,
            and until then those expenses stay in their own currency. Changing back restores them.
          </p>,
          `Change to ${newBase}`,
          true,
        );
        if (!ok) return;
      }
    }

    const saved = await updateTrip(trip.id, (d) => {
      let t: Trip = d;
      t.name = fieldNow(opened.name, name.trim().slice(0, 80), t.name);
      t.subtitle = fieldNow(opened.subtitle, subtitle.trim(), t.subtitle);
      if (start !== t.startDate || end !== t.endDate) t = resizeDays(t, start, end);
      t.baseCurrency = cur.toUpperCase();
      const used = t.expenses.map((x) => x.currency);
      const addedByOthers = t.currencies.filter((c) => !opened.currencies.includes(c));
      t.currencies = [...new Set([t.baseCurrency, ...extra, ...addedByOthers, ...used])];
      return applyPeople(t, draftsOf(opened), ppl);
    });
    fill(saved);
    toast('Trip settings saved');
  };

  return (
    <section aria-labelledby="set-h">
      <PageHead tab="settings" id="set-h" title="Trip settings" fact={share === undefined ? ' ' : share && !share.ended ? 'Shared with your group' : 'Only on this phone'} />
      <div style="max-width:640px"><CoverPicker trip={trip} /></div>
      <form onSubmit={onSubmit} noValidate style="max-width:640px">
        <div class="field">
          <label for="ts-name">Trip name</label>
          <input id="ts-name" type="text" value={name} maxLength={80} onInput={(e) => setName(e.currentTarget.value)} />
        </div>
        <div class="field">
          <label for="ts-sub">Subtitle</label>
          <input id="ts-sub" type="text" value={subtitle} placeholder="e.g. Lisbon · Sintra · Porto" onInput={(e) => setSubtitle(e.currentTarget.value)} />
        </div>
        <div class="row2">
          <div class="field">
            <label for="ts-start">First day</label>
            <input id="ts-start" type="date" value={startIn} onInput={(e) => setStart(e.currentTarget.value)} />
          </div>
          <div class="field">
            <label for="ts-end">Last day</label>
            <input id="ts-end" type="date" value={endIn} min={startIn} onInput={(e) => setEnd(e.currentTarget.value)} />
          </div>
        </div>
        <div class="row2">
          <div class="field">
            <label for="ts-cur">Home currency</label>
            <ChoiceBox id="ts-cur" label="Home currency" options={COMMON_CURRENCIES} maxLength={3} autoCapitalize="characters" value={curIn} onChange={(v) => setCur(v.toUpperCase())} />
            <p class="hint">What your card is charged in. Settle-up is shown in it.</p>
          </div>
          <CurrencyChips base={curIn} value={others} onChange={saveCurrencies} />
        </div>
        <TravellersEditor value={people} onChange={setPeople} onRemove={onRemove} />
        <p class="err" role="alert">{err}</p>
        <button class="primary" type="submit">Save settings</button>
      </form>

      <SharePanel trip={trip} />

      <TabOrderPanel />

      <h3 class="sub">This trip</h3>
      <div class="btnrow">
        <button type="button" class="ghost" onClick={() => exportTrip(trip)}>Export trip file</button>
        <button type="button" class="ghost" onClick={() => shareOrDownload(new Blob([tripToText(trip)], { type: 'text/plain;charset=utf-8' }), exportFileName(trip, 'txt'))}>
          Save a readable copy
        </button>
        <button type="button" class="ghost" onClick={async () => { const c = await duplicateTrip(trip); if (c) go(tripHref(c.id, 'settings')); }}>Duplicate</button>
        <button type="button" class="danger" onClick={async () => { if (await removeTrip(trip)) go('#/'); }}>Delete trip</button>
      </div>
      <p class="note">Export makes a file you can keep as a backup or send to someone travelling with you. They import it into their own copy of the app.</p>
      <p class="note">A readable copy is the whole plan, bookings, taxi cards and phrases as plain text. Save it to Notes or Files and it opens on any phone, with no app and no internet.</p>
    </section>
  );
}
