import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Phrase, Phrasebook, TaxiCard, Trip } from '../../model/schema';
import { confirmDialog, toast } from '../../ui/dialogs';
import { dropPhrase, dropTaxi, putEmergency, putPhrase, putTaxi, type EmergencyRow } from '../../logic/phraseEdit';
import { translateUrl } from '../../logic/phrases';
import { CHANGED, savePb } from './save';

interface Common {
  trip: Trip;
  /** The phrasebook as it was when the form opened. */
  before: Phrasebook;
  onDone: () => void;
  /** Hears whether the form holds anything not saved yet. */
  onDirty: (dirty: boolean) => void;
}

/** Tells the page when something was typed. */
function useDirty(onDirty: (d: boolean) => void, value: unknown) {
  const now = JSON.stringify(value);
  const [atStart] = useState(now);
  useLayoutEffect(() => onDirty(now !== atStart), [now]);
}

/** Heading, boxes, and Save, Cancel and Delete always in view. */
function FormPage({ title, check, save, onDone, remove, children }: {
  title: string;
  /** What is missing, or ''. */
  check: () => string;
  save: () => Promise<unknown>;
  onDone: () => void;
  /** Asks, then removes and says what to tell; '' when the answer was no. */
  remove?: () => Promise<string>;
  children: ComponentChildren;
}) {
  const [err, setErr] = useState('');
  const busy = useRef(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    const missing = check();
    setErr(missing);
    if (missing || busy.current) return;
    busy.current = true;
    try {
      await save();
      toast('Saved');
      onDone();
    } finally {
      busy.current = false;
    }
  };
  const del = async () => {
    const told = await remove!();
    if (!told) return;
    toast(told);
    onDone();
  };
  return (
    <form class="editor sh-form" onSubmit={submit} noValidate aria-labelledby="pf-h">
      <h2 class="sec" id="pf-h">{title}</h2>
      {children}
      <div class="btnrow sticky-save">
        <p class="err" role="alert" style="flex-basis:100%;margin:0">{err}</p>
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        {remove && <button class="danger" type="button" style="margin-left:auto" onClick={del}>Delete</button>}
      </div>
    </form>
  );
}

const Translate = ({ text, lang }: { text: string; lang: string }) =>
  lang && text.trim() ? <p class="hint"><a class="btn" href={translateUrl(text, lang)} target="_blank" rel="noopener">Open Google Translate</a> Copy the words, then paste them here.</p> : null;

const local = (pb: Phrasebook) => pb.languageName || 'the local language';

export function PhraseForm({ trip, before, gi, pi, onDone, onDirty }: Common & { gi: number; pi: number | null }) {
  const opened: Phrase = pi === null ? { en: '', local: '', roman: '' } : before.groups[gi].phrases[pi];
  const [f, setF] = useState(opened);
  const [group, setGroup] = useState(gi);
  useDirty(onDirty, [f, group]);
  const first = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (pi === null) first.current?.focus(); }, []);
  const lang = trip.phrasebook.language;
  const set = (k: keyof Phrase) => (e: Event) => {
    const v = (e.currentTarget as HTMLInputElement).value;
    setF((o) => ({ ...o, [k]: v }));
  };
  const at = pi === null ? null : { gi, pi };
  const remove = async () => {
    if (!(await confirmDialog('Delete this phrase?', <p>“{opened.en || opened.local}” will be removed from your phrases.</p>, 'Delete phrase', true))) return '';
    let ok = false;
    await savePb(trip.id, (pb) => { ok = dropPhrase(pb, before, at!); });
    return ok ? 'Deleted' : CHANGED;
  };
  return (
    <FormPage
      title={pi === null ? 'Add a phrase' : 'Edit phrase'}
      check={() => (f.en.trim() || f.local.trim() ? '' : 'Type the phrase in English first.')}
      save={() => savePb(trip.id, (pb) => putPhrase(pb, before, at, f, group))}
      onDone={onDone}
      remove={at ? remove : undefined}
    >
      <div class="field">
        <label for="pe-en">In English</label>
        <input id="pe-en" ref={first} type="text" maxLength={200} value={f.en} onInput={set('en')} />
      </div>
      <div class="field">
        <label for="pe-lo">In {local(trip.phrasebook)}</label>
        <input id="pe-lo" type="text" lang={lang || undefined} dir="auto" value={f.local} onInput={set('local')} />
        <Translate text={f.en} lang={lang} />
      </div>
      <div class="field">
        <label for="pe-ro">How to say it (optional)</label>
        <input id="pe-ro" type="text" value={f.roman} placeholder="e.g. oh-bree-GAH-doo" onInput={set('roman')} />
      </div>
      {before.groups.length > 1 && (
        <div class="field">
          <label for="pe-g">Group</label>
          <select id="pe-g" value={group} onChange={(e) => setGroup(Number(e.currentTarget.value))}>
            {before.groups.map((g, i) => <option key={i} value={i}>{g.name}</option>)}
          </select>
        </div>
      )}
    </FormPage>
  );
}

export function TaxiForm({ trip, before, i, onDone, onDirty }: Common & { i: number | null }) {
  const opened: TaxiCard = i === null ? { name: '', local: '', address: '' } : before.taxiCards[i];
  const [f, setF] = useState(opened);
  useDirty(onDirty, f);
  const lang = trip.phrasebook.language;
  // Hotels and saved places to start from.
  const sources = [
    ...trip.bookings.filter((b) => /hotel|stay|apartment|hostel|ryokan|airbnb/i.test(b.kind)).map((b) => ({ key: 'b' + b.id, name: b.title.replace(/\s*\(fictional\)/i, ''), address: b.mapQuery })),
    ...trip.places.map((p) => ({ key: 'p' + p.id, name: p.name, address: '' })),
  ];
  const set = (k: keyof TaxiCard) => (e: Event) => {
    const v = (e.currentTarget as HTMLInputElement).value;
    setF((o) => ({ ...o, [k]: v }));
  };
  const pick = (key: string) => {
    const s = sources.find((x) => x.key === key);
    if (s) setF((o) => ({ ...o, name: s.name, address: o.address || s.address }));
  };
  const remove = async () => {
    if (!(await confirmDialog('Delete this taxi card?', <p>“{opened.name || opened.local}” will be removed from your taxi cards.</p>, 'Delete card', true))) return '';
    let ok = false;
    await savePb(trip.id, (pb) => { ok = dropTaxi(pb, before, i!); });
    return ok ? 'Deleted' : CHANGED;
  };
  return (
    <FormPage
      title={i === null ? 'Add a taxi card' : 'Edit taxi card'}
      check={() => (f.name.trim() || f.local.trim() ? '' : 'Type the name of the place first.')}
      save={() => savePb(trip.id, (pb) => putTaxi(pb, before, i, f))}
      onDone={onDone}
      remove={i === null ? undefined : remove}
    >
      {i === null && sources.length > 0 && (
        <div class="field">
          <label for="tx-s">Start from</label>
          <select id="tx-s" onChange={(e) => pick(e.currentTarget.value)}>
            <option value="">Your hotels and places…</option>
            {sources.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
          </select>
        </div>
      )}
      <div class="field">
        <label for="tx-n">Place (in English)</label>
        <input id="tx-n" type="text" value={f.name} onInput={set('name')} />
      </div>
      <div class="field">
        <label for="tx-l">Name in {local(trip.phrasebook)}</label>
        <input id="tx-l" type="text" lang={lang || undefined} dir="auto" value={f.local} onInput={set('local')} />
        <Translate text={f.name} lang={lang} />
      </div>
      <div class="field">
        <label for="tx-a">Address</label>
        <textarea id="tx-a" rows={2} dir="auto" value={f.address} placeholder="As written locally, if you have it" onInput={set('address')} />
      </div>
    </FormPage>
  );
}

export function EmergencyForm({ trip, before, onDone, onDirty }: Common) {
  const [rows, setRows] = useState<EmergencyRow[]>(() => before.emergency.map((x, from) => ({ ...x, from })));
  const [notes, setNotes] = useState(before.emergencyNotes ?? '');
  useDirty(onDirty, [rows.filter((r) => r.from !== undefined || r.label || r.number), notes]);
  const change = (i: number, k: 'label' | 'number', v: string) => setRows((o) => o.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const check = () => {
    const bare = rows.find((r) => r.label.trim() && !r.number.trim());
    return bare ? `Add the number for ${bare.label.trim()}, or take it off.` : '';
  };
  return (
    <FormPage title="Emergency card" check={check} save={() => savePb(trip.id, (pb) => putEmergency(pb, before, rows, notes))} onDone={onDone}>
      <span class="lbl" id="em-l">Numbers to call</span>
      <div role="group" aria-labelledby="em-l">
        {rows.map((r, i) => (
          <div class="ph-sosrow" key={i}>
            <input type="text" aria-label="What it’s for" placeholder="e.g. Police" value={r.label} onInput={(e) => change(i, 'label', e.currentTarget.value)} />
            <input type="tel" aria-label="Number" placeholder="112" value={r.number} onInput={(e) => change(i, 'number', e.currentTarget.value)} />
            <button type="button" class="iconbtn" aria-label={`Take off ${r.label || r.number || 'this row'}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
      </div>
      <button type="button" class="ghost" onClick={() => setRows([...rows, { label: '', number: '' }])}>Add a number</button>
      <div class="field" style="margin-top:14px">
        <label for="ph-notes">Notes for whoever helps you</label>
        <textarea id="ph-notes" rows={4} maxLength={2000} value={notes} placeholder="Allergies, medicines, insurance policy and hotline, someone to call at home" onInput={(e) => setNotes(e.currentTarget.value)} />
        <p class="hint">Included in trip files you export. If you share this trip, your group sees these notes too, and they’re kept in the trip’s online copy.</p>
      </div>
      <p class="hint">Where you’re staying is added from your hotel bookings.</p>
    </FormPage>
  );
}
