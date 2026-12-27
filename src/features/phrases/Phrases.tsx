import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Phrase, Phrasebook, TaxiCard, Trip } from '../../model/schema';
import { confirmDialog, promptText, toast } from '../../ui/dialogs';
import { useFormPage } from '../../ui/useFormPage';
import { LANGUAGES, addStarter, allPhrases, canSpeak, findPhrases, speak, type FoundCard, type FoundPhrase } from '../../logic/phrases';
import { addGroup, dropGroup, nameGroup } from '../../logic/phraseEdit';
import { go, tripHref } from '../../router';
import { EmergencyForm, PhraseForm, TaxiForm } from './PhraseForms';
import { PhraseShow, SosShow, TaxiShow } from './Cards';
import { CHANGED, savePb } from './save';

type Showing = { kind: 'phrase'; p: Phrase } | { kind: 'taxi'; c: TaxiCard } | { kind: 'sos' } | null;

/** The form an address stands for. Positions are only used to open it: see logic/phraseEdit. */
type Form =
  | { kind: 'phrase'; gi: number; pi: number | null }
  | { kind: 'taxi'; i: number | null }
  | { kind: 'sos' };

function formAt(sub: string, pb: Phrasebook): Form | null {
  if (sub === 'sos') return { kind: 'sos' };
  if (sub === 'taxi-new') return { kind: 'taxi', i: null };
  const taxi = /^taxi-(\d+)$/.exec(sub);
  if (taxi) return pb.taxiCards[Number(taxi[1])] ? { kind: 'taxi', i: Number(taxi[1]) } : null;
  const fresh = /^new-(\d+)$/.exec(sub);
  if (fresh) return pb.groups[Number(fresh[1])] ? { kind: 'phrase', gi: Number(fresh[1]), pi: null } : null;
  const old = /^phrase-(\d+)-(\d+)$/.exec(sub);
  if (old && pb.groups[Number(old[1])]?.phrases[Number(old[2])]) return { kind: 'phrase', gi: Number(old[1]), pi: Number(old[2]) };
  return null;
}

/** `sub` is 'edit' for the edit view, or the address of a form (see formAt and useFormPage). */
export function Phrases({ trip, sub = '' }: { trip: Trip; sub?: string }) {
  const pb = trip.phrasebook;
  const lang = pb.language;
  const home = tripHref(trip.id, 'phrases');
  const [show, setShow] = useState<Showing>(null);
  const [view, setView] = useState<'phrases' | 'taxi'>('phrases');
  const [group, setGroup] = useState('');
  const [q, setQ] = useState('');
  const [todoOpen, setTodoOpen] = useState<boolean | null>(null);

  // The phrasebook as it was when the form opened: what others change meanwhile is kept.
  const held = useRef<{ sub: string; form: Form | null; before: Phrasebook } | null>(null);
  if (held.current?.sub !== sub) held.current = { sub, form: formAt(sub, pb), before: structuredClone(pb) };
  const { form, before } = held.current!;
  const what = { phrase: 'this phrase', taxi: 'this taxi card', sos: 'the emergency card' }[form?.kind ?? 'phrase'];
  const page = useFormPage({ open: form ? sub : '', home, what });
  const open = (to: string) => page.enter(tripHref(trip.id, 'phrases', to));

  // The edit view opens at its top, and Done returns to the same spot in the list.
  const editing = sub === 'edit';
  const wasAt = useRef(sub);
  const listAt = useRef(0);
  const entered = useRef(false);
  useLayoutEffect(() => {
    const was = wasAt.current;
    wasAt.current = sub;
    if (sub === 'edit' && was === '') scrollTo({ top: 0 });
    if (sub === '' && was === 'edit') scrollTo({ top: listAt.current });
  }, [sub]);
  const startEditing = () => {
    listAt.current = scrollY;
    entered.current = true;
    go(tripHref(trip.id, 'phrases', 'edit'));
  };
  const stopEditing = () => {
    if (entered.current) history.back();
    else location.replace(home);
  };

  if (form) {
    const common = { trip, before, onDone: page.close, onDirty: page.onDirty };
    if (form.kind === 'phrase') return <PhraseForm key={sub} {...common} gi={form.gi} pi={form.pi} />;
    if (form.kind === 'taxi') return <TaxiForm key={sub} {...common} i={form.i} />;
    return <EmergencyForm key={sub} {...common} />;
  }

  const all = allPhrases(pb);
  const todo = all.filter(({ p }) => !p.local);
  const ready = all.length - todo.length;
  const searching = !editing && !!q.trim();
  const found = searching ? findPhrases(pb, q) : null;
  // Groups with nothing to show yet are only in the edit view.
  const groups = pb.groups.map((g, gi) => ({ g, gi })).filter(({ g }) => editing || g.phrases.some((p) => p.local));
  const picked = groups.some(({ g }) => g.name === group) ? group : '';
  const openTodo = todoOpen ?? !ready;

  const starter = async () => {
    let n = 0;
    await savePb(trip.id, (p) => { n = addStarter(p); });
    toast(n ? `${n} phrases added, to fill in` : 'You have them all already');
  };
  const newGroup = async () => {
    const name = (await promptText('New group', 'Group name', ''))?.trim().slice(0, 40);
    if (!name) return;
    let ok = false;
    await savePb(trip.id, (p) => { ok = addGroup(p, name); });
    if (ok) setGroup(name);
    // An empty group only shows in the edit view, with its button to add a phrase.
    if (!editing) startEditing();
    toast(ok ? 'Group added' : `There is already a group called “${name}”`);
  };
  const setLang = (code: string) =>
    savePb(trip.id, (p) => {
      p.language = code;
      p.languageName = LANGUAGES.find(([c]) => c === code)?.[1] ?? '';
    });

  const phrases = (list: FoundPhrase[]) => (
    <ul class="ph-list">
      {list.map(({ p, gi, pi }) => (
        <PhraseRow key={`${gi}-${pi}`} p={p} lang={lang} edit={editing || !p.local}
          onTap={() => (editing || !p.local ? open(`phrase-${gi}-${pi}`) : setShow({ kind: 'phrase', p }))} />
      ))}
    </ul>
  );
  const cards = (list: FoundCard[]) => (
    <ul class="ph-list">
      {list.map(({ c, i }) => (
        <li key={i}>
          <button type="button" class="ph-row" onClick={() => (editing ? open(`taxi-${i}`) : setShow({ kind: 'taxi', c }))}>
            <span class="t">
              <b lang={(c.local && lang) || undefined} dir="auto">{c.local || c.name}</b>
              {c.local && c.name && c.name !== c.local && <small>{c.name}</small>}
              {c.address && <small dir="auto">{c.address}</small>}
            </span>
            {editing && <Pencil />}
          </button>
        </li>
      ))}
    </ul>
  );
  const languageBox = (
    <div class="field ph-lang">
      <label for="ph-lang">Language</label>
      <select id="ph-lang" value={lang} onChange={(e) => setLang(e.currentTarget.value)}>
        <option value="">Choose…</option>
        {LANGUAGES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
        {lang && !LANGUAGES.some(([c]) => c === lang) && <option value={lang}>{pb.languageName || lang}</option>}
      </select>
    </div>
  );
  const addMore = (
    <div class="pl-two ph-more">
      <button type="button" class="ghost" onClick={newGroup}>New group</button>
      <button type="button" class="ghost" onClick={starter}>Common phrases</button>
    </div>
  );

  return (
    <section aria-labelledby="ph-h">
      <div class="dayhero ph-hero">
        <div class="ph-title">
          <div>
            <h2 class="sec" id="ph-h">{editing ? 'Edit phrases' : 'Phrases'}</h2>
            {!editing && <p class="meta">{[pb.languageName, ready ? `${ready} ready to use` : 'nothing ready to use yet'].filter(Boolean).join(', ')}</p>}
          </div>
          {editing
            ? <button type="button" class="primary" onClick={stopEditing}>Done</button>
            : <button type="button" class="ghost" onClick={startEditing}>Edit</button>}
        </div>
        {(editing || !lang) && languageBox}
        {!editing && <button type="button" class="ph-sos" onClick={() => setShow({ kind: 'sos' })}>Emergency card</button>}
        {!editing && (all.length > 0 || pb.taxiCards.length > 0 || q) && (
          <input type="search" aria-label="Search phrases" placeholder="Search phrases or taxi cards" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
        )}
      </div>

      {found ? (
        <div class="ph-found">
          <p class="hint" role="status">
            {found.phrases.length + found.cards.length ? `${found.phrases.length + found.cards.length} found` : `Nothing found for “${q.trim()}”.`}
          </p>
          {found.phrases.length > 0 && phrases(found.phrases)}
          {found.cards.length > 0 && <><h3>Taxi cards</h3>{cards(found.cards)}</>}
        </div>
      ) : (
        <>
          <div class="sh-views ph-views" role="group" aria-label="Show">
            <button type="button" aria-pressed={view === 'phrases'} onClick={() => setView('phrases')}>Phrases</button>
            <button type="button" aria-pressed={view === 'taxi'} onClick={() => setView('taxi')}>Taxi cards</button>
          </div>

          {view === 'taxi' ? (
            <>
              {pb.taxiCards.length > 0
                ? cards(pb.taxiCards.map((c, i) => ({ c, i })))
                : <p class="placeholder">Show a driver where you’re going, in their language. Start with your hotel.</p>}
              {(editing || !pb.taxiCards.length) && <button type="button" class="ghost ph-new" onClick={() => open('taxi-new')}>Add a taxi card</button>}
            </>
          ) : (
            <>
              {groups.length > 1 && (
                <div class="chips ph-groups" role="group" aria-label="Group">
                  <button type="button" class="chip" aria-pressed={!picked} onClick={() => setGroup('')}>All</button>
                  {groups.map(({ g, gi }) => <button key={gi} type="button" class="chip" aria-pressed={picked === g.name} onClick={() => setGroup(g.name)}>{g.name}</button>)}
                </div>
              )}
              {groups.filter(({ g }) => !picked || g.name === picked).map(({ g, gi }) => (
                <div class="ph-group" key={gi}>
                  <h3>{g.name}</h3>
                  {editing && <GroupTools trip={trip} gi={gi} onRenamed={(name) => { if (picked) setGroup(name); }} />}
                  {phrases(g.phrases.map((p, pi) => ({ p, gi, pi })).filter(({ p }) => editing || p.local))}
                  {editing && <button type="button" class="ghost ph-new" onClick={() => open(`new-${gi}`)}>Add a phrase to {g.name}</button>}
                </div>
              ))}
              {!all.length && !editing && <p class="placeholder">Start with the phrases most trips need, then fill in the local words before you go.</p>}
              {!editing && todo.length > 0 && (
                <div class="ph-todo">
                  <button type="button" class="pl-fold" aria-expanded={openTodo} onClick={() => setTodoOpen(!openTodo)}>
                    <span>{todo.length} still to fill in</span>
                    <span class="mark" aria-hidden="true">{openTodo ? '▾' : '▸'}</span>
                  </button>
                  {openTodo && phrases(todo)}
                </div>
              )}
              {(editing || !all.length) && addMore}
            </>
          )}
        </>
      )}

      {show?.kind === 'phrase' && <PhraseShow p={show.p} lang={lang} onClose={() => setShow(null)} />}
      {show?.kind === 'taxi' && <TaxiShow trip={trip} c={show.c} onClose={() => setShow(null)} />}
      {show?.kind === 'sos' && <SosShow trip={trip} onClose={() => setShow(null)} onEdit={() => { setShow(null); open('sos'); }} />}
    </section>
  );
}

const Pencil = () => <span class="roundbtn" aria-hidden="true">✎</span>;

/** Tap the row to show the phrase big, or to edit it; 🔊 says it without opening anything. */
function PhraseRow({ p, lang, edit, onTap }: { p: Phrase; lang: string; edit: boolean; onTap: () => void }) {
  return (
    <li>
      <button type="button" class="ph-row" onClick={onTap}>
        <span class="t">
          {p.local ? <b lang={lang || undefined} dir="auto">{p.local}</b> : <b>{p.en}</b>}
          {p.local ? p.en && <small>{p.en}</small> : <small class="ph-missing">Not filled in yet</small>}
        </span>
        {edit && <Pencil />}
      </button>
      {!edit && canSpeak() && <button type="button" class="roundbtn ph-say" aria-label={`Say “${p.en || p.local}”`} onClick={() => speak(p.local, lang)}>🔊</button>}
    </li>
  );
}

function GroupTools({ trip, gi, onRenamed }: { trip: Trip; gi: number; onRenamed: (name: string) => void }) {
  const g = trip.phrasebook.groups[gi];
  const rename = async () => {
    const before = structuredClone(trip.phrasebook);
    const name = (await promptText('Rename group', 'Group name', g.name))?.trim().slice(0, 40);
    if (!name || name === g.name) return;
    let how = '';
    await savePb(trip.id, (p) => { how = nameGroup(p, before, gi, name); });
    if (how === 'done') onRenamed(name);
    else toast(how === 'gone' ? 'Not renamed: someone else changed or removed it meanwhile' : `There is already a group called “${name}”`);
  };
  const remove = async () => {
    const before = structuredClone(trip.phrasebook);
    const n = g.phrases.length;
    const what = n ? `Its ${n === 1 ? 'phrase' : `${n} phrases`} will be deleted too.` : 'It has no phrases in it.';
    if (!(await confirmDialog(`Delete “${g.name}”?`, <p>{what}</p>, 'Delete group', true))) return;
    let ok = false;
    await savePb(trip.id, (p) => { ok = dropGroup(p, before, gi); });
    toast(ok ? 'Deleted' : CHANGED);
  };
  return (
    <div class="ph-grouptools">
      <button type="button" class="link" aria-label={`Rename ${g.name}`} onClick={rename}>Rename</button>
      <button type="button" class="link danger-link" aria-label={`Delete ${g.name}`} onClick={remove}>Delete group</button>
    </div>
  );
}
