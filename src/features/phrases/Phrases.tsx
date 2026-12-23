import { useState } from 'preact/hooks';
import type { Phrase, Phrasebook, TaxiCard, Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { confirmDialog, promptText, toast } from '../../ui/dialogs';
import { Fold } from '../../ui/Fold';
import { ShowCard } from '../../ui/ShowCard';
import { LANGUAGES, addStarter, canSpeak, speak, stayTonight, translateUrl } from '../../logic/phrases';

const ext = { target: '_blank', rel: 'noopener' } as const;
const savePb = (tripId: string, fn: (pb: Phrasebook) => void) => updateTrip(tripId, (t) => { fn(t.phrasebook); });

type Showing =
  | { kind: 'phrase'; p: Phrase }
  | { kind: 'taxi'; c: TaxiCard }
  | { kind: 'sos' }
  | null;

export function Phrases({ trip }: { trip: Trip }) {
  const pb = trip.phrasebook;
  const [show, setShow] = useState<Showing>(null);
  const lang = pb.language;
  const count = pb.groups.reduce((n, g) => n + g.phrases.length, 0);

  const setLang = (code: string) =>
    savePb(trip.id, (p) => {
      p.language = code;
      p.languageName = LANGUAGES.find(([c]) => c === code)?.[1] ?? '';
    });
  const starter = async () => {
    let n = 0;
    await savePb(trip.id, (p) => { n = addStarter(p); });
    toast(n ? `Added ${n} phrases. Tap ✎ to fill in the ${pb.languageName || 'local'} words.` : 'You have them all already');
  };
  const addGroup = async () => {
    const name = (await promptText('New group', 'Group name', ''))?.trim();
    if (!name) return;
    await savePb(trip.id, (p) => { if (!p.groups.some((g) => g.name === name)) p.groups.push({ name: name.slice(0, 40), phrases: [] }); });
  };

  return (
    <section aria-labelledby="ph-h">
      <div class="dayhead">
        <div>
          <h2 class="sec" id="ph-h" style="margin:0">Phrases</h2>
          <p class="bsub">Tap Show to hold a phrase up in big letters{canSpeak() ? ', or 🔊 to hear it' : ''}.</p>
        </div>
      </div>

      <div class="ph-top">
        <button type="button" class="ph-sos" onClick={() => setShow({ kind: 'sos' })}>🆘 Emergency card</button>
        <div class="field ph-lang">
          <label for="ph-lang">Language</label>
          <select id="ph-lang" value={lang} onChange={(e) => setLang(e.currentTarget.value)}>
            <option value="">Choose…</option>
            {LANGUAGES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            {lang && !LANGUAGES.some(([c]) => c === lang) && <option value={lang}>{pb.languageName || lang}</option>}
          </select>
        </div>
      </div>

      {pb.groups.map((g, gi) => (
        <Fold key={g.name} name={`ph-${g.name}`} title={g.name} extra={g.phrases.length} class="ph-group">
          <ul class="ph-list">
            {g.phrases.map((p, pi) => (
              <PhraseRow key={`${pi}-${p.en}`} trip={trip} gi={gi} pi={pi} p={p} onShow={() => setShow({ kind: 'phrase', p })} />
            ))}
          </ul>
          <AddPhrase trip={trip} gi={gi} />
          <div class="ph-grouptools">
            <button type="button" class="link" onClick={async () => {
              const name = (await promptText('Rename group', 'Group name', g.name))?.trim();
              if (name) await savePb(trip.id, (p) => { p.groups[gi].name = name.slice(0, 40); });
            }}>Rename group</button>
            <button type="button" class="link danger-link" onClick={async () => {
              if (g.phrases.length && !(await confirmDialog(`Remove “${g.name}”?`, <p>Its {g.phrases.length} phrases will be removed too.</p>, 'Remove', true))) return;
              await savePb(trip.id, (p) => { p.groups.splice(gi, 1); });
            }}>Remove group</button>
          </div>
        </Fold>
      ))}

      <div class="btnrow ph-add">
        <button type="button" class="ghost" onClick={starter}>{count ? '+ Add common phrases' : '+ Start with common phrases'}</button>
        <button type="button" class="ghost" onClick={addGroup}>+ New group</button>
      </div>
      {!lang && <p class="hint">Choose the language first, so 🔊 and Translate use it.</p>}

      <TaxiCards trip={trip} onShow={(c) => setShow({ kind: 'taxi', c })} />
      <EmergencyEditor trip={trip} />

      {show?.kind === 'phrase' && (
        <ShowCard label={show.p.en} onClose={() => setShow(null)}
          actions={canSpeak() && show.p.local && <button type="button" class="ghost" onClick={() => speak(show.p.local, lang)}>🔊 Say it</button>}>
          <p class="sc-big" lang={lang || undefined}>{show.p.local || show.p.en}</p>
          {show.p.roman && <p class="sc-mid">{show.p.roman}</p>}
          <p class="sc-small">{show.p.en}</p>
        </ShowCard>
      )}
      {show?.kind === 'taxi' && <TaxiShow trip={trip} c={show.c} onClose={() => setShow(null)} />}
      {show?.kind === 'sos' && <SosShow trip={trip} onClose={() => setShow(null)} />}
    </section>
  );
}

function PhraseRow({ trip, gi, pi, p, onShow }: { trip: Trip; gi: number; pi: number; p: Phrase; onShow: () => void }) {
  const [editing, setEditing] = useState(false);
  const lang = trip.phrasebook.language;
  if (editing) return <li class="ph-editing"><PhraseEditor trip={trip} gi={gi} pi={pi} p={p} onDone={() => setEditing(false)} /></li>;
  return (
    <li class={p.local ? '' : 'todo'}>
      <div class="t">
        <small>{p.en}</small>
        {p.local ? <b lang={lang || undefined}>{p.local}</b> : <span class="ph-missing">Not filled in yet</span>}
        {p.roman && <small class="roman">{p.roman}</small>}
      </div>
      <div class="ph-tools">
        {p.local ? (
          <>
            {canSpeak() && <button type="button" class="btn iconish" aria-label={`Say “${p.en}”`} onClick={() => speak(p.local, lang)}>🔊</button>}
            <button type="button" class="btn" onClick={onShow}>Show</button>
          </>
        ) : (
          lang && <a class="btn" href={translateUrl(p.en, lang)} {...ext}>Translate ↗</a>
        )}
        <button type="button" class="btn iconish" aria-label={`Edit “${p.en}”`} onClick={() => setEditing(true)}>✎</button>
      </div>
    </li>
  );
}

function PhraseEditor({ trip, gi, pi, p, onDone }: { trip: Trip; gi: number; pi: number; p: Phrase; onDone: () => void }) {
  const [f, setF] = useState(p);
  const [group, setGroup] = useState(gi);
  const lang = trip.phrasebook.language;
  const id = `${gi}-${pi}`;
  const set = (k: keyof Phrase) => (e: Event) => {
    const v = (e.currentTarget as HTMLInputElement).value;
    setF((o) => ({ ...o, [k]: v }));
  };
  const save = async (e: Event) => {
    e.preventDefault();
    if (!f.en.trim() && !f.local.trim()) return;
    const next = { en: f.en.trim(), local: f.local.trim(), roman: f.roman.trim() };
    await savePb(trip.id, (pb) => {
      if (group === gi) pb.groups[gi].phrases[pi] = next;
      else {
        pb.groups[gi].phrases.splice(pi, 1);
        pb.groups[group].phrases.push(next);
      }
    });
    toast('Saved');
    onDone();
  };
  const remove = async () => {
    await savePb(trip.id, (pb) => { pb.groups[gi].phrases.splice(pi, 1); });
    toast('Removed');
    onDone();
  };
  return (
    <form class="editor ph-edit" onSubmit={save} noValidate>
      <div class="field">
        <label for={`pe-en-${id}`}>In English</label>
        <input id={`pe-en-${id}`} type="text" value={f.en} onInput={set('en')} />
      </div>
      <div class="field">
        <label for={`pe-lo-${id}`}>In {trip.phrasebook.languageName || 'the local language'}</label>
        <input id={`pe-lo-${id}`} type="text" lang={lang || undefined} value={f.local} onInput={set('local')} />
        {lang && f.en.trim() && <p class="hint"><a href={translateUrl(f.en, lang)} {...ext}>Look it up in Google Translate ↗</a> and paste it here.</p>}
      </div>
      <div class="field">
        <label for={`pe-ro-${id}`}>How to say it (optional)</label>
        <input id={`pe-ro-${id}`} type="text" value={f.roman} placeholder="e.g. oh-bree-GAH-doo" onInput={set('roman')} />
      </div>
      {trip.phrasebook.groups.length > 1 && (
        <div class="field">
          <label for={`pe-g-${id}`}>Group</label>
          <select id={`pe-g-${id}`} value={group} onChange={(e) => setGroup(Number(e.currentTarget.value))}>
            {trip.phrasebook.groups.map((g, i) => <option key={g.name} value={i}>{g.name}</option>)}
          </select>
        </div>
      )}
      <div class="btnrow">
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        <button class="danger" type="button" style="margin-left:auto" onClick={remove}>Remove</button>
      </div>
    </form>
  );
}

function AddPhrase({ trip, gi }: { trip: Trip; gi: number }) {
  const [text, setText] = useState('');
  return (
    <form class="pk-add" onSubmit={async (e) => {
      e.preventDefault();
      if (!text.trim()) return;
      await savePb(trip.id, (pb) => { pb.groups[gi].phrases.push({ en: text.trim().slice(0, 200), local: '', roman: '' }); });
      setText('');
    }}>
      <input type="text" value={text} placeholder="Add a phrase in English" aria-label="New phrase in English" onInput={(e) => setText(e.currentTarget.value)} />
      <button class="ghost" type="submit">Add</button>
    </form>
  );
}

/* ---------- taxi cards ---------- */

function TaxiCards({ trip, onShow }: { trip: Trip; onShow: (c: TaxiCard) => void }) {
  const cards = trip.phrasebook.taxiCards;
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  return (
    <Fold name="ph-taxi" title="🚕 Taxi cards" extra={cards.length || ''} class="ph-taxi">
      <p class="hint">Show the driver where you’re going, in their language.</p>
      <ul class="ph-list">
        {cards.map((c, i) =>
          editing === i ? (
            <li key={i} class="ph-editing"><TaxiEditor trip={trip} index={i} card={c} onDone={() => setEditing(null)} /></li>
          ) : (
            <li key={i}>
              <div class="t">
                <b lang={trip.phrasebook.language || undefined}>{c.local || c.name}</b>
                {c.local && c.name !== c.local && <small>{c.name}</small>}
                {c.address && <small>{c.address}</small>}
              </div>
              <div class="ph-tools">
                <button type="button" class="btn" onClick={() => onShow(c)}>Show</button>
                <button type="button" class="btn iconish" aria-label={`Edit ${c.name}`} onClick={() => setEditing(i)}>✎</button>
              </div>
            </li>
          ),
        )}
      </ul>
      {editing === 'new' ? (
        <TaxiEditor trip={trip} index={-1} card={{ name: '', local: '', address: '' }} onDone={() => setEditing(null)} />
      ) : (
        <button type="button" class="ghost" onClick={() => setEditing('new')}>+ Add a taxi card</button>
      )}
    </Fold>
  );
}

function TaxiEditor({ trip, index, card, onDone }: { trip: Trip; index: number; card: TaxiCard; onDone: () => void }) {
  const [f, setF] = useState(card);
  const lang = trip.phrasebook.language;
  const id = index < 0 ? 'new' : String(index);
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
  const save = async (e: Event) => {
    e.preventDefault();
    if (!f.name.trim() && !f.local.trim()) return;
    const next = { name: f.name.trim(), local: f.local.trim(), address: f.address.trim() };
    await savePb(trip.id, (pb) => {
      if (index < 0) pb.taxiCards.push(next);
      else pb.taxiCards[index] = next;
    });
    toast('Saved');
    onDone();
  };
  const remove = async () => {
    await savePb(trip.id, (pb) => { pb.taxiCards.splice(index, 1); });
    onDone();
  };
  return (
    <form class="editor ph-edit" onSubmit={save} noValidate>
      {index < 0 && sources.length > 0 && (
        <div class="field">
          <label for={`tx-s-${id}`}>Start from</label>
          <select id={`tx-s-${id}`} onChange={(e) => pick(e.currentTarget.value)}>
            <option value="">Your hotels and places…</option>
            {sources.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
          </select>
        </div>
      )}
      <div class="field">
        <label for={`tx-n-${id}`}>Place (in English)</label>
        <input id={`tx-n-${id}`} type="text" value={f.name} onInput={set('name')} />
      </div>
      <div class="field">
        <label for={`tx-l-${id}`}>Name in {trip.phrasebook.languageName || 'the local language'}</label>
        <input id={`tx-l-${id}`} type="text" lang={lang || undefined} value={f.local} onInput={set('local')} />
        {lang && f.name.trim() && <p class="hint"><a href={translateUrl(f.name, lang)} {...ext}>Look it up in Google Translate ↗</a></p>}
      </div>
      <div class="field">
        <label for={`tx-a-${id}`}>Address</label>
        <textarea id={`tx-a-${id}`} rows={2} value={f.address} placeholder="As written locally, if you have it" onInput={set('address')} />
      </div>
      <div class="btnrow">
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        {index >= 0 && <button class="danger" type="button" style="margin-left:auto" onClick={remove}>Remove</button>}
      </div>
    </form>
  );
}

function TaxiShow({ trip, c, onClose }: { trip: Trip; c: TaxiCard; onClose: () => void }) {
  const pb = trip.phrasebook;
  // Use the phrasebook's own "take me to" line when it's filled in.
  const ask = pb.groups.flatMap((g) => g.phrases).find((p) => /take me to/i.test(p.en) && p.local);
  return (
    <ShowCard label={`Taxi card: ${c.name}`} onClose={onClose}
      actions={canSpeak() && (c.local || ask) && <button type="button" class="ghost" onClick={() => speak([ask?.local, c.local].filter(Boolean).join('. '), pb.language)}>🔊 Say it</button>}>
      <p class="sc-small">{ask ? <span lang={pb.language || undefined}>{ask.local}</span> : 'Please take me to:'}</p>
      <p class="sc-big" lang={pb.language || undefined}>{c.local || c.name}</p>
      {c.address && <p class="sc-mid">{c.address}</p>}
      {c.local && c.name && c.name !== c.local && <p class="sc-small">{c.name}</p>}
    </ShowCard>
  );
}

/* ---------- emergency ---------- */

function SosShow({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const pb = trip.phrasebook;
  const stay = stayTonight(trip);
  const help = pb.groups.flatMap((g) => g.phrases).filter((p) => p.local && /help|ambulance|doctor|police|hospital/i.test(p.en)).slice(0, 3);
  return (
    <ShowCard label="Emergency card" onClose={onClose}>
      <div class="sos">
        {pb.emergency.length ? (
          <ul class="sos-nums">
            {pb.emergency.map((x, i) => (
              <li key={i}><a href={`tel:${x.number.replace(/[^\d+]/g, '')}`}><b>{x.number}</b><span>{x.label}</span></a></li>
            ))}
          </ul>
        ) : (
          <p class="sc-mid">No emergency numbers yet. Add them on the Phrases tab.</p>
        )}
        {help.length > 0 && (
          <ul class="sos-help">
            {help.map((p) => {
              const words = <><b lang={pb.language || undefined}>{p.local}</b> <small>{p.en}</small></>;
              return (
                <li key={p.en}>
                  {canSpeak() ? (
                    <button type="button" class="sos-say" aria-label={`Say “${p.en}”`} onClick={() => speak(p.local, pb.language)}><span aria-hidden="true">🔊</span> {words}</button>
                  ) : words}
                </li>
              );
            })}
          </ul>
        )}
        {stay && (
          <div class="sos-stay">
            <small>We are staying at</small>
            <b>{stay.name.replace(/\s*\(fictional\)/i, '')}</b>
            {stay.address && <span>{stay.address}</span>}
          </div>
        )}
        {trip.travellers.length > 0 && <p class="sc-small">Travellers: {trip.travellers.map((t) => t.name).join(', ')}</p>}
        {pb.emergencyNotes && <p class="sos-notes">{pb.emergencyNotes}</p>}
      </div>
    </ShowCard>
  );
}

function EmergencyEditor({ trip }: { trip: Trip }) {
  const pb = trip.phrasebook;
  const [rows, setRows] = useState(() => pb.emergency.map((x) => ({ ...x })));
  const [notes, setNotes] = useState(pb.emergencyNotes ?? '');
  const [dirty, setDirty] = useState(false);
  const change = (i: number, k: 'label' | 'number', v: string) => {
    setRows((o) => o.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
    setDirty(true);
  };
  const save = async (e: Event) => {
    e.preventDefault();
    await savePb(trip.id, (p) => {
      p.emergency = rows.map((r) => ({ label: r.label.trim(), number: r.number.trim() })).filter((r) => r.label || r.number).map((r) => ({ label: r.label || 'Emergency', number: r.number }));
      p.emergencyNotes = notes.trim().slice(0, 2000);
    });
    setDirty(false);
    toast('Emergency card saved');
  };
  return (
    <Fold name="ph-sos" title="🆘 Emergency card" class="ph-sosedit">
      <form onSubmit={save} noValidate>
        <p class="hint">Numbers to call, plus where you’re staying (from your hotel bookings) and anything a helper should know.</p>
        {rows.map((r, i) => (
          <div class="ph-sosrow" key={i}>
            <input type="text" aria-label="What it’s for" placeholder="e.g. Police" value={r.label} onInput={(e) => change(i, 'label', e.currentTarget.value)} />
            <input type="tel" aria-label="Number" placeholder="112" value={r.number} onInput={(e) => change(i, 'number', e.currentTarget.value)} />
            <button type="button" class="btn iconish" aria-label="Remove this number" onClick={() => { setRows(rows.filter((_, j) => j !== i)); setDirty(true); }}>×</button>
          </div>
        ))}
        <button type="button" class="ghost" onClick={() => { setRows([...rows, { label: '', number: '' }]); setDirty(true); }}>+ Add a number</button>
        <div class="field" style="margin-top:10px">
          <label for="ph-notes">Notes for whoever helps you</label>
          <textarea id="ph-notes" rows={3} value={notes} placeholder="Allergies, medicines, insurance policy and hotline, someone to call at home" onInput={(e) => { setNotes(e.currentTarget.value); setDirty(true); }} />
          <p class="hint">Included in trip files you export. If you share this trip, your group sees these notes too, and they’re kept in the trip’s online copy.</p>
        </div>
        <button class="primary" type="submit" disabled={!dirty}>Save</button>
      </form>
    </Fold>
  );
}
