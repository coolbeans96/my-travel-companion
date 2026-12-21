import { useState } from 'preact/hooks';
import type { PackingItem, Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { Luggage } from './Luggage';
import { confirmDialog, toast } from '../../ui/dialogs';
import {
  addCategory, categorySuggestions, forgetCategory, fullyPacked, isPacked, needs, newPackingItem,
  packProgress, rememberCategory, removeCategory, renameCategory, setPacked,
} from '../../logic/packing';

const whoKey = (tripId: string) => 'tc.packwho.' + tripId;

export function Packing({ trip }: { trip: Trip }) {
  const people = trip.travellers;
  const [who, setWho] = useState<string>(() => {
    const saved = localStorage.getItem(whoKey(trip.id)) ?? '';
    if (saved === '' || people.some((p) => p.id === saved)) return people.length === 1 ? people[0].id : saved;
    return '';
  });
  const [editing, setEditing] = useState<string | null>(null);
  const pick = (id: string) => {
    setWho(id);
    try { localStorage.setItem(whoKey(trip.id), id); } catch { /* fine */ }
  };

  const save = (fn: (t: Trip) => void) => updateTrip(trip.id, (t) => { fn(t); });
  const toggle = (k: PackingItem, tid: string, on: boolean) =>
    save((t) => { t.packing.items = t.packing.items.map((x) => (x.id === k.id ? setPacked(x, tid, on) : x)); });

  const all = packProgress(trip);
  const shown = (k: PackingItem) => !who || needs(k, who);
  const person = people.find((p) => p.id === who);

  return (
    <section aria-labelledby="pk-h">
      <div class="dayhead">
        <div>
          <h2 class="sec" id="pk-h" style="margin:0">Packing</h2>
          <p class="bsub">Each person ticks their own. Shared items (✦) only need packing once.</p>
        </div>
      </div>

      {people.length > 1 && (
        <div class="pk-who" role="group" aria-label="Whose list">
          <WhoButton label="Everyone" p={all} on={who === ''} onClick={() => pick('')} />
          {people.map((p) => (
            <WhoButton key={p.id} label={p.name} p={packProgress(trip, p.id)} on={who === p.id} onClick={() => pick(p.id)} />
          ))}
        </div>
      )}
      {people.length > 1 && (
        <p class="pk-showing" role="status">
          {person
            ? <>Showing <b>{person.name}’s</b> list: tick what {person.name} has packed.</>
            : <>Showing <b>everyone’s</b> list: each person ticks their own name.</>}
        </p>
      )}
      {people.length === 1 && <p class="hint">{all.done} of {all.total} packed.</p>}

      <Luggage trip={trip} who={who} />

      {trip.packing.categories.map((cat) => {
        const list = trip.packing.items.filter((k) => k.category === cat && shown(k));
        const done = list.filter((k) => (who ? isPacked(k, who) : fullyPacked(k))).length;
        const have = new Set(trip.packing.items.filter((k) => k.category === cat).map((k) => k.name.toLowerCase()));
        const ideas = (trip.packing.ideas.find((g) => g.category === cat)?.items ?? []).filter((n) => !have.has(n.toLowerCase()));
        return (
          <details class="pk-cat" key={cat} open>
            <summary>
              {cat}
              <span class={`n${list.length && done === list.length ? ' full' : ''}`}>{list.length ? `${done}/${list.length}` : 'empty'}</span>
            </summary>
            {list.length > 0 && (
              <ul class="pklist">
                {list.map((k) =>
                  editing === k.id ? (
                    <li key={k.id} class="pk-editing"><ItemEditor trip={trip} item={k} onDone={() => setEditing(null)} /></li>
                  ) : (
                    <Row key={k.id} trip={trip} k={k} who={who} onToggle={toggle} onEdit={() => setEditing(k.id)} />
                  ),
                )}
              </ul>
            )}
            <AddItem
              label={person ? `Add for ${person.name}` : people.length > 1 ? 'Add for everyone' : 'Add an item'}
              onAdd={(name) => save((t) => { t.packing.items.push(newPackingItem(t, name, cat, who ? [who] : undefined)); })}
            />
            {ideas.length > 0 && (
              <div class="pk-ideas" aria-label={`Ideas for ${cat}`}>
                {ideas.map((n) => (
                  <button key={n} type="button" class="btn" onClick={() => save((t) => { t.packing.items.push(newPackingItem(t, n, cat)); })}>+ {n}</button>
                ))}
              </div>
            )}
          </details>
        );
      })}

      <Categories trip={trip} />
    </section>
  );
}

function WhoButton({ label, p, on, onClick }: { label: string; p: { done: number; total: number }; on: boolean; onClick: () => void }) {
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <button type="button" aria-pressed={on} onClick={onClick}>
      <b>{on ? '✓ ' : ''}{label}</b>
      <small>{p.done}/{p.total} packed</small>
      <span class={`pk-bar${p.total && p.done === p.total ? ' full' : ''}`} aria-hidden="true"><i style={`width:${pct}%`} /></span>
    </button>
  );
}

function Row({ trip, k, who, onToggle, onEdit }: { trip: Trip; k: PackingItem; who: string; onToggle: (k: PackingItem, tid: string, on: boolean) => void; onEdit: () => void }) {
  const packer = k.shared && k.packedBy[0] ? trip.travellers.find((t) => t.id === k.packedBy[0])?.name : '';
  const forSome = k.travellerIds.length < trip.travellers.length;
  const names = k.travellerIds.map((id) => trip.travellers.find((t) => t.id === id)?.name).filter(Boolean).join(', ');
  // One person (or a one-person trip): a single tick. Everyone: a tick per person who needs it.
  const solo = who || (trip.travellers.length === 1 ? trip.travellers[0].id : '');
  const done = solo ? isPacked(k, solo) : fullyPacked(k);
  const each = k.travellerIds.map((id) => trip.travellers.find((t) => t.id === id)).filter((t) => !!t);
  return (
    <li class={done ? 'done' : ''}>
      {solo ? (
        <label class="tick">
          <input type="checkbox" checked={isPacked(k, solo)} aria-label={`${k.name}: packed`} onChange={(e) => onToggle(k, solo, e.currentTarget.checked)} />
        </label>
      ) : (
        <span class="tick pk-count" aria-hidden="true">
          {done ? '✅' : k.shared ? '' : `${k.packedBy.length}/${k.travellerIds.length}`}
        </span>
      )}
      <div class="t">
        <b>{k.name}</b>
        {k.shared && <small class="shared">✦ Shared: one of you packs it{packer ? ` · ${packer} has` : ''}</small>}
        {solo && forSome && !who && <small>For {names}</small>}
        {!solo && (
          <div class="pk-ticks" role="group" aria-label={`Who has packed ${k.name}`}>
            {each.map((t) => (
              <label key={t.id} class={`pk-tick${k.packedBy.includes(t.id) ? ' on' : ''}`}>
                <input type="checkbox" checked={k.packedBy.includes(t.id)} onChange={(e) => onToggle(k, t.id, e.currentTarget.checked)} />
                {t.name}
              </label>
            ))}
          </div>
        )}
      </div>
      <button type="button" class="btn iconish" aria-label={`Edit ${k.name}`} onClick={onEdit}>✎</button>
    </li>
  );
}

function AddItem({ label, onAdd }: { label: string; onAdd: (name: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form class="pk-add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onAdd(text); setText(''); } }}>
      <input type="text" value={text} placeholder={label} aria-label={label} onInput={(e) => setText(e.currentTarget.value)} />
      <button class="ghost" type="submit">Add</button>
    </form>
  );
}

function ItemEditor({ trip, item, onDone }: { trip: Trip; item: PackingItem; onDone: () => void }) {
  const [name, setName] = useState(item.name);
  const [cat, setCat] = useState(item.category);
  const [whoIds, setWhoIds] = useState(item.travellerIds);
  const [shared, setShared] = useState(item.shared);
  const [err, setErr] = useState('');
  const save = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Give the item a name.');
    if (!whoIds.length) return setErr('Pick at least one person.');
    await updateTrip(trip.id, (t) => {
      const k = t.packing.items.find((x) => x.id === item.id);
      if (!k) return;
      k.name = name.trim().slice(0, 120);
      k.category = cat;
      k.travellerIds = trip.travellers.map((p) => p.id).filter((id) => whoIds.includes(id));
      k.shared = shared && k.travellerIds.length > 1;
      k.packedBy = k.packedBy.filter((id) => k.travellerIds.includes(id));
      if (k.shared) k.packedBy = k.packedBy.slice(0, 1);
    });
    toast('Saved');
    onDone();
  };
  const remove = async () => {
    await updateTrip(trip.id, (t) => { t.packing.items = t.packing.items.filter((x) => x.id !== item.id); });
    toast('Removed');
    onDone();
  };
  return (
    <form class="editor pk-edit" onSubmit={save} noValidate aria-label={`Edit ${item.name}`}>
      <div class="row2">
        <div class="field">
          <label for={`pe-n-${item.id}`}>Item</label>
          <input id={`pe-n-${item.id}`} type="text" value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </div>
        <div class="field">
          <label for={`pe-c-${item.id}`}>Category</label>
          <select id={`pe-c-${item.id}`} value={cat} onChange={(e) => setCat(e.currentTarget.value)}>
            {trip.packing.categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>
      {trip.travellers.length > 1 && (
        <fieldset>
          <legend>Who needs it</legend>
          <div class="chips">
            {trip.travellers.map((p) => (
              <label class="chip" key={p.id}>
                <input type="checkbox" checked={whoIds.includes(p.id)} onChange={(e) => setWhoIds(e.currentTarget.checked ? [...whoIds, p.id] : whoIds.filter((x) => x !== p.id))} /> {p.name}
              </label>
            ))}
          </div>
          <label class="inline">
            <input type="checkbox" checked={shared} disabled={whoIds.length < 2} onChange={(e) => setShared(e.currentTarget.checked)} />
            Shared: one of them packing it is enough
          </label>
        </fieldset>
      )}
      <p class="err" role="alert">{err}</p>
      <div class="btnrow">
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        <button class="danger" type="button" style="margin-left:auto" onClick={remove}>Remove</button>
      </div>
    </form>
  );
}

/** Add your own categories, rename or remove them, and pick from suggestions. */
function Categories({ trip }: { trip: Trip }) {
  const [text, setText] = useState('');
  const [, bump] = useState(0);
  const { suggested, mine } = categorySuggestions(trip);
  const add = async (name: string, remember = true) => {
    const n = name.trim();
    if (!n) return;
    let used = '';
    await updateTrip(trip.id, (t) => { used = addCategory(t, n); });
    if (remember) rememberCategory(used);
    toast(`Added “${used}”`);
  };
  const rename = async (from: string, to: string) => {
    if (!to.trim() || to.trim() === from) return;
    let ok = false;
    await updateTrip(trip.id, (t) => { ok = renameCategory(t, from, to); });
    if (ok) {
      rememberCategory(to.trim());
      toast('Renamed');
    } else toast('There’s already a category with that name');
  };
  const remove = async (c: string) => {
    const n = trip.packing.items.filter((k) => k.category === c).length;
    if (n && !(await confirmDialog(`Remove “${c}”?`, <p>Its {n} item{n === 1 ? '' : 's'} will move to Other.</p>, 'Remove', true))) return;
    await updateTrip(trip.id, (t) => removeCategory(t, c));
    toast('Category removed');
  };
  return (
    <details class="pk-cat pk-manage">
      <summary>Categories</summary>
      <p class="hint">Add your own categories. They’re remembered on this phone and offered on your other trips too.</p>
      <form class="pk-add" onSubmit={(e) => { e.preventDefault(); void add(text); setText(''); }}>
        <input type="text" value={text} maxLength={40} placeholder="New category, e.g. Baby things" aria-label="New category" onInput={(e) => setText(e.currentTarget.value)} />
        <button class="primary" type="submit">Add</button>
      </form>
      {(suggested.length > 0 || mine.length > 0) && (
        <div class="pk-sugg">
          {mine.length > 0 && <span>Yours:</span>}
          {mine.map((c) => (
            <span key={c} class="pk-mine">
              <button type="button" class="btn" onClick={() => add(c)}>+ {c}</button>
              <button type="button" class="link" aria-label={`Stop offering ${c}`} onClick={() => { forgetCategory(c); bump((n) => n + 1); }}>×</button>
            </span>
          ))}
          {suggested.length > 0 && <span>Suggested:</span>}
          {suggested.map((c) => <button key={c} type="button" class="btn" onClick={() => add(c, false)}>+ {c}</button>)}
        </div>
      )}
      {trip.packing.categories.map((c) => (
        <div class="pk-catrow" key={c}>
          <input
            type="text"
            defaultValue={c}
            maxLength={40}
            aria-label={`Rename ${c}`}
            onBlur={(e) => rename(c, e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget as HTMLInputElement).blur(); } }}
          />
          <button type="button" class="btn iconish" aria-label={`Remove ${c}`} onClick={() => remove(c)}>×</button>
        </div>
      ))}
    </details>
  );
}
