import { useEffect, useRef, useState } from 'preact/hooks';
import type { Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { toast } from '../../ui/dialogs';
import { PageHead } from '../../ui/PageHead';
import {
  addCategory, categoriesOf, categoryEmoji, categoryLabel, guessCategory, initials, nearItem, needs, newPackingItem, onList, packProgress,
  sameItem, splitNames,
} from '../../logic/packing';
import { Categories } from './Categories';
import { Luggage } from './Luggage';
import { usePackHelp } from './PackHelp';
import { CategorySelect, PackTable } from './PackTable';

const whoKey = (tripId: string) => 'tc.packwho.' + tripId;
const foldKey = (tripId: string) => 'tc.packfold.' + tripId;
const remember = (key: string, v: string) => { try { localStorage.setItem(key, v); } catch { /* fine */ } };
function readFolded(tripId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(foldKey(tripId)) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Ideas shown before "more ideas". */
const FEW = 1;

/** Choices for what's being typed. `need` is null until changed: whoever's list is showing. `cat` is for a single item, `each` for one of several, by its name. */
interface Choice { need: string[] | null; shared: boolean; cat: string; each: Record<string, string> }

export function Packing({ trip }: { trip: Trip }) {
  const people = trip.travellers;
  const [saved, setWho] = useState<string>(() => localStorage.getItem(whoKey(trip.id)) ?? '');
  const person = people.length === 1 ? people[0] : people.find((p) => p.id === saved);
  const who = person?.id ?? '';
  const forWho = who ? [who] : people.map((p) => p.id);

  const [text, setText] = useState('');
  const [pick, setPick] = useState<Choice>({ need: null, shared: false, cat: '', each: {} });
  const [lastCat, setLastCat] = useState('');
  const [fresh, setFresh] = useState<string[]>([]);
  const [folded, setFolded] = useState(() => readFolded(trip.id));
  const [ideasOpen, setIdeasOpen] = useState(false);
  const [allIdeas, setAllIdeas] = useState(false);
  const [, redraw] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const adding = useRef(false);

  const save = async (fn: (t: Trip) => void) => {
    // Drawn again either way: a tick that couldn't be saved goes back to how it was.
    try { await updateTrip(trip.id, (t) => { fn(t); }); } finally { redraw((n) => n + 1); }
  };
  const fold = (next: string[]) => { setFolded(next); remember(foldKey(trip.id), JSON.stringify(next)); };

  const reset = () => setPick({ need: null, shared: false, cat: '', each: {} });
  const type = (v: string) => {
    setText(v);
    const ns = splitNames(v);
    if (!ns.length) reset();
    // A category picked for the first item stays with it once there are several.
    else if (ns.length > 1 && pick.cat) setPick({ ...pick, cat: '', each: { [ns[0].toLowerCase()]: pick.cat, ...pick.each } });
  };
  const show = (id: string) => {
    setWho(id);
    remember(whoKey(trip.id), id);
    setFresh([]);
    setPick({ ...pick, need: null, shared: false });
  };

  const items = trip.packing.items;
  const names = splitNames(text);
  const cats = categoriesOf(trip);
  const need = people.filter((p) => (pick.need ?? forWho).includes(p.id)).map((p) => p.id);
  const catFor = (n: string) => {
    const c = pick.each[n.toLowerCase()];
    return c && cats.includes(c) ? c : guessCategory(trip, n, lastCat);
  };
  const oneCat = names.length !== 1 ? '' : cats.includes(pick.cat) ? pick.cat : catFor(names[0]);
  const already = items.filter((k) => names.some((n) => sameItem(k.name, n)));
  const hits = names.length ? items.filter((k) => names.some((n) => k.name.toLowerCase().includes(n.toLowerCase()) || nearItem(k.name, n))) : null;

  const put = async (list: { name: string; cat: string }[], needBy: string[], shared: boolean) => {
    if (adding.current) return; // a double tap
    adding.current = true;
    const ids: string[] = [];
    let used: string[] = [];
    await save((t) => {
      ids.length = 0;
      used = list.map(({ cat }) => (t.packing.categories.includes(cat) ? cat : addCategory(t, cat)));
      list.forEach(({ name }, i) => {
        const k = { ...newPackingItem(t, name, used[i], needBy), shared: shared && needBy.length > 1 };
        ids.push(k.id);
        t.packing.items.push(k);
      });
    }).finally(() => { adding.current = false; });
    setFresh(ids);
    // What was just added is never hidden in a closed category.
    if (folded.some((c) => used.includes(c))) fold(folded.filter((c) => !used.includes(c)));
    toast(list.length > 1 ? `Added ${list.length} items` : `Added to ${categoryLabel(used[0])}`, {
      label: 'Undo',
      run: () => void save((t) => { t.packing.items = t.packing.items.filter((k) => !ids.includes(k.id)); }),
    });
  };
  const add = async (e: Event) => {
    e.preventDefault();
    if (!names.length) return input.current?.focus();
    await put(names.map((name) => ({ name, cat: oneCat || catFor(name) })), need, pick.shared);
    if (names.length === 1 && pick.cat) setLastCat(pick.cat);
    setText('');
    reset();
  };

  const ideas = trip.packing.ideas.flatMap((g) => g.items.map((name) => ({ name, cat: g.category }))).filter((x) => !items.some((k) => sameItem(k.name, x.name)));
  const mine = items.filter((k) => !who || onList(k, who));
  const showIdeas = !names.length && ideas.length > 0 && (ideasOpen || !mine.length);
  // The ideas close with the next tap somewhere else, once that tap has done its job.
  useEffect(() => {
    if (!ideasOpen) return;
    // Not at once: a tick is only saved after its click, and drawing in between would put it back.
    let later: ReturnType<typeof setTimeout> | undefined;
    const away = (e: Event) => { if (!tools.current?.contains(e.target as Node)) later = setTimeout(() => setIdeasOpen(false), 0); };
    addEventListener('click', away);
    return () => { clearTimeout(later); removeEventListener('click', away); };
  }, [ideasOpen]);

  // What was just added is green long enough to find it, then fades.
  useEffect(() => {
    if (!fresh.length) return;
    const t = setTimeout(() => setFresh([]), 4000);
    return () => clearTimeout(t);
  }, [fresh]);

  const all = packProgress(trip, who);
  const full = all.total > 0 && all.done === all.total;
  const short = initials(people.map((p) => p.name));
  const help = usePackHelp({ people, person, short });

  return (
    <section aria-labelledby="pk-h">
      <div ref={tools}>
        <PageHead tab="packing" id="pk-h" title="Packing" live action={help.button} fact={full ? '✓ All packed' : all.total ? `${all.done} of ${all.total} packed` : 'Nothing on the list yet'}>
          <span class={`pk-bar${full ? ' full' : ''}`} aria-hidden="true"><i style={`width:${all.total ? Math.round((all.done / all.total) * 100) : 0}%`} /></span>
          {people.length > 1 && (
            <div class="who pk-who" role="group" aria-label="Whose list">
              <button type="button" aria-pressed={!who} onClick={() => show('')}><b>Everyone</b></button>
              {people.map((p, i) => {
                const n = packProgress(trip, p.id);
                return (
                  <button key={p.id} type="button" aria-pressed={who === p.id} onClick={() => show(p.id)}>
                    <span class="pk-av" aria-hidden="true">{short[i]}</span>
                    <span><b>{p.name}</b> <small>{n.done} of {n.total}</small></span>
                  </button>
                );
              })}
            </div>
          )}
          {help.guide}
          <form class="addrow sh-add pk-add" onSubmit={add} autocomplete="off">
            <div class="pk-q">
              <input ref={input} type="text" value={text} enterkeyhint="done" placeholder="Add or find an item" aria-label="Add or find an item. Use commas to add several."
                onFocus={() => setIdeasOpen(true)}
                // Finding something and tapping Done on the keyboard doesn't add it a second time.
                onKeyDown={(e) => { if (e.key === 'Enter' && already.length) { e.preventDefault(); e.currentTarget.blur(); } }} onInput={(e) => type(e.currentTarget.value)} />
              {text && (
                <button type="button" aria-label="Clear" onPointerDown={(e) => e.preventDefault()} onClick={() => { type(''); input.current?.focus(); }}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              )}
            </div>
            <button class={already.length ? 'pk-anyway' : 'primary'} type="submit">{already.length ? 'Add anyway' : 'Add'}</button>
          </form>
          <div role="status">
            {already.length > 0 && (
              <div class="pinwarn pk-found">
                <b>Already on the list</b>
                {already.map((k) => (
                  <span key={k.id}>
                    {k.name}, in {categoryLabel(k.category)}
                    {who && !onList(k, who) ? `, needed by ${people.filter((p) => needs(k, p.id)).map((p) => p.name).join(', ')}` : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
          {(names.length === 1 || (ideasOpen && !names.length)) && <p class="pk-commas">Use commas to add multiple items.</p>}
          {names.length > 0 && (
            <div class="pk-pick" role="group" aria-label={names.length > 1 ? 'Choices for the new items' : 'Choices for the new item'}>
              {people.length > 1 && (
                <div class="pk-pickwho">
                  <span>Needed by</span>
                  {people.map((p, i) => (
                    <label key={p.id}>
                      <input type="checkbox" checked={need.includes(p.id)} aria-label={p.name} onChange={(e) => {
                        const next = e.currentTarget.checked ? [...need, p.id] : need.filter((x) => x !== p.id);
                        if (!next.length) toast('Someone has to need it');
                        setPick({ ...pick, need: next.length ? next : need });
                      }} />
                      <span class="pk-av" aria-hidden="true">{short[i]}</span>
                    </label>
                  ))}
                  <label class={`sh${need.length < 2 ? ' off' : ''}`}>
                    <input type="checkbox" checked={pick.shared && need.length > 1} onChange={(e) => setPick({ ...pick, shared: e.currentTarget.checked })} />Shared
                  </label>
                </div>
              )}
              {names.length > 1 ? (
                <ul class="pk-each">
                  {names.map((n) => (
                    <li key={n.toLowerCase()}>
                      <b>{n}</b>
                      <CategorySelect trip={trip} value={catFor(n)} label={`Category for ${n}`} onPick={(c) => setPick({ ...pick, each: { ...pick.each, [n.toLowerCase()]: c } })} />
                    </li>
                  ))}
                </ul>
              ) : (
                <CategoryChips cats={cats} on={oneCat} onPick={(cat) => setPick({ ...pick, cat })} />
              )}
            </div>
          )}
        </PageHead>
        {showIdeas && (
          // Pressing an idea keeps the keyboard and the ideas open, to tap several.
          <div class="sh-ideas" role="group" aria-label="Ideas" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
            {(allIdeas ? ideas : ideas.slice(0, FEW)).map((x) => (
              <button key={x.cat + x.name} type="button" onClick={() => void put([x], forWho, false)}>+ {x.name}</button>
            ))}
            {ideas.length > FEW && (
              <button type="button" class="more" aria-expanded={allIdeas} onClick={() => setAllIdeas(!allIdeas)}>
                {allIdeas ? 'Fewer ideas' : `${ideas.length - FEW} more idea${ideas.length - FEW > 1 ? 's' : ''}`}
              </button>
            )}
          </div>
        )}
      </div>

      <PackTable
        trip={trip} person={person} hits={hits} fresh={fresh} save={save}
        folded={folded} onFold={(c) => fold(folded.includes(c) ? folded.filter((x) => x !== c) : [...folded, c])}
      />
      <Luggage trip={trip} who={who} />
      <Categories trip={trip} save={save} onRenamed={(from, to) => {
        fold(folded.map((c) => (c === from ? to : c)));
        if (lastCat === from) setLastCat(to);
      }} />
    </section>
  );
}

/** One line of categories to slide through, starting at the one that's on. */
function CategoryChips({ cats, on, onPick }: { cats: string[]; on: string; onPick: (c: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const tapped = useRef('');
  useEffect(() => {
    if (tapped.current === on) return;
    const b = box.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box.current && b) box.current.scrollLeft = b.offsetLeft - 10;
  }, [on]);
  return (
    <div class="pk-cats" ref={box}>
      {cats.map((c) => (
        <button key={c} type="button" aria-pressed={c === on} onClick={() => { tapped.current = c; onPick(c); }}>{categoryEmoji(c)} {categoryLabel(c)}</button>
      ))}
    </div>
  );
}
