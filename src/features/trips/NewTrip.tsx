import { useState } from 'preact/hooks';
import { createTrip } from '../../model/factory';
import { addCategory, myCategories } from '../../logic/packing';
import { addTrip } from '../../db/trips';
import { addDays, daysBetween, isIsoDate, localToday } from '../../model/util';
import { go, tripHref } from '../../router';
import { ChoiceBox } from '../../ui/ChoiceBox';
import { COMMON_CURRENCIES, TravellersEditor, isCurrency, type TravellerDraft } from './fields';

export function NewTrip() {
  const start0 = addDays(localToday(), 30);
  const [name, setName] = useState('');
  const [start, setStart] = useState(start0);
  const [end, setEnd] = useState(addDays(start0, 6));
  const [cur, setCur] = useState('BND');
  const [people, setPeople] = useState<TravellerDraft[]>([{ name: '', short: '' }]);
  const [err, setErr] = useState('');

  const submit = async (e: Event) => {
    e.preventDefault();
    const names = people.filter((p) => p.name.trim());
    if (!name.trim()) return setErr('Give the trip a name.');
    if (!isIsoDate(start) || !isIsoDate(end)) return setErr('Pick a start and end date.');
    if (end < start) return setErr('The end date is before the start date.');
    if (daysBetween(start, end) >= 120) return setErr('Trips can be at most 120 days long.');
    if (!isCurrency(cur)) return setErr('Use a 3-letter currency code, like BND or JPY.');
    if (!names.length) return setErr('Add at least one traveller.');
    const trip = createTrip({ name, startDate: start, endDate: end, baseCurrency: cur, travellerNames: names.map((p) => p.name) });
    // Packing categories you made on earlier trips come along.
    for (const c of myCategories()) addCategory(trip, c);
    trip.travellers.forEach((t, i) => {
      const s = names[i].short.trim();
      if (s) t.short = s.slice(0, 3);
    });
    await addTrip(trip);
    go(tripHref(trip.id));
  };

  return (
    <>
      <header class="top">
        <div class="wrap">
          <div>
            <a class="back" href="#/">← Your trips</a>
            <h1>New trip</h1>
          </div>
        </div>
      </header>
      <main class="wrap" id="main" style="max-width:640px">
        <form onSubmit={submit} noValidate>
          <div class="field">
            <label for="nt-name">Trip name</label>
            <input id="nt-name" type="text" value={name} maxLength={80} placeholder="e.g. Seoul in spring" onInput={(e) => setName(e.currentTarget.value)} required />
          </div>
          <div class="row2">
            <div class="field">
              <label for="nt-start">First day</label>
              <input id="nt-start" type="date" value={start} onInput={(e) => {
                const v = e.currentTarget.value;
                if (isIsoDate(v) && isIsoDate(start) && isIsoDate(end)) setEnd(addDays(v, Math.max(0, daysBetween(start, end))));
                setStart(v);
              }} required />
            </div>
            <div class="field">
              <label for="nt-end">Last day</label>
              <input id="nt-end" type="date" value={end} min={start} onInput={(e) => setEnd(e.currentTarget.value)} required />
            </div>
          </div>
          <div class="field" style="max-width:220px">
            <label for="nt-cur">Home currency</label>
            <ChoiceBox id="nt-cur" label="Home currency" options={COMMON_CURRENCIES} value={cur} maxLength={3} autoCapitalize="characters" onChange={(v) => setCur(v.toUpperCase())} />
            <p class="hint">What your card is charged in. Everyone settles up in this. Add the trip’s local currencies in Settings.</p>
          </div>
          <TravellersEditor value={people} onChange={setPeople} />
          <p class="err" role="alert">{err}</p>
          <div class="btnrow">
            <button class="primary" type="submit">Create trip</button>
            <a class="ghost" href="#/" style="text-decoration:none;display:inline-flex;align-items:center">Cancel</a>
          </div>
        </form>
      </main>
    </>
  );
}
