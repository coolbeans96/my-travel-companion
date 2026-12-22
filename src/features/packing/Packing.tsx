import { useState } from 'preact/hooks';
import type { PackingItem, Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { Luggage } from './Luggage';
import { confirmDialog, toast } from '../../ui/dialogs';
import {
  addCategory, categorySuggestions, forgetCategory, fullyPacked, isPacked, needs, newPackingItem,
  packProgress, rememberCategory, removeCategory, renameCategory, setPacked, sharedPacker, splitNames,
  bagName, bagOf, setBag, tidyBags,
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
  const addMany = (names: string[], cat: string) => {
    if (!names.length) return;
    void save((t) => { for (const n of names) t.packing.items.push(newPackingItem(t, n, cat, who ? [who] : undefined)); });
    if (names.length > 1) toast(`Added ${names.length} items`);
  };

  return (
    <section aria-labelledby="pk-h">
      <h2 class="sec" id="pk-h">Packing</h2>

      {people.length > 1 && (
        <div class="seg pk-who" role="group" aria-label="Whose list">
          <button type="button" aria-pressed={who === ''} onClick={() => pick('')}>Everyone <small>{all.done}/{all.total}</small></button>
          {people.map((p) => {
            const pp = packProgress(trip, p.id);
            return <button key={p.id} type="button" aria-pressed={who === p.id} onClick={() => pick(p.id)}>{p.name} <small>{pp.done}/{pp.total}</small></button>;
          })}
        </div>
      )}
      <Progress label={person ? person.name : people.length > 1 ? 'Everyone' : 'Packed'} p={person ? packProgress(trip, person.id) : all} />
      {people.length > 1 && !person && <p class="hint pk-tip">Tick each person’s name once they’ve packed theirs.</p>}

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
              <span class={`n${list.length && done === list.length ? ' full' : ''}`}>{list.length ? `${done} of ${list.length} done` : 'empty'}</span>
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
              label={person ? `Add for ${person.name}` : people.length > 1 ? 'Add for all' : 'Add'}
              onAdd={(names) => addMany(names, cat)}
            />
            {ideas.length > 0 && (
              <details class="pk-more">
                <summary>Ideas ({ideas.length})</summary>
                <div class="pk-ideas" aria-label={`Ideas for ${cat}`}>
                  {ideas.map((n) => (
                    <button key={n} type="button" class="btn" onClick={() => save((t) => { t.packing.items.push(newPackingItem(t, n, cat)); })}>+ {n}</button>
                  ))}
                </div>
              </details>
            )}
          </details>
        );
      })}

      <Categories trip={trip} />
    </section>
  );
}

/** One bar for whoever's list is showing; green with "All packed" at the end. */
function Progress({ label, p }: { label: string; p: { done: number; total: number } }) {
  const full = p.total > 0 && p.done === p.total;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <div class={`pk-progress${full ? ' full' : ''}`} role="status">
      <span>{label}</span>
      <b>{full ? '✓ All packed' : p.total ? `${p.done} of ${p.total} packed` : 'Nothing on the list yet'}</b>
      <span class={`pk-bar${full ? ' full' : ''}`} aria-hidden="true"><i style={`width:${pct}%`} /></span>
    </div>
  );
}

function Row({ trip, k, who, onToggle, onEdit }: { trip: Trip; k: PackingItem; who: string; onToggle: (k: PackingItem, tid: string, on: boolean) => void; onEdit: () => void }) {
  const nameOf = (id: string) => trip.travellers.find((t) => t.id === id)?.name ?? '';
  const packerId = sharedPacker(k);
  const packer = packerId ? nameOf(packerId) : '';
  const forSome = k.travellerIds.length < trip.travellers.length;
  const names = k.travellerIds.map(nameOf).filter(Boolean).join(', ');
  // One person (or a one-person trip): a single tick. Everyone: a tick per person who needs it.
  const solo = who || (trip.travellers.length === 1 ? trip.travellers[0].id : '');
  const done = solo ? isPacked(k, solo) : fullyPacked(k);
  const each = k.travellerIds.map((id) => trip.travellers.find((t) => t.id === id)).filter((t) => !!t);
  // Someone else packed this shared item: shown as done, but only they can untick it.
  const byOther = !!solo && !!packerId && packerId !== solo;
  const boxId = `pk-${k.id}`;
  const hasBags = trip.packing.bags.length > 0;
  // Everyone's list, own items: each person picks a bag on their own list; here it's just shown.
  const inBags = each
    .map((t) => {
      const b = trip.packing.bags.find((x) => x.id === bagOf(k, t.id));
      return b ? (each.length > 1 ? `${t.name}: ${bagName(trip, b)}` : bagName(trip, b)) : '';
    })
    .filter(Boolean)
    .join(' · ');
  // On everyone's list the packer's name is on the tick itself, so the note just says Shared.
  const sharedNote = k.shared && <small class="shared">{!packer ? 'Shared · one person packs it for everyone' : solo ? `Shared · ${packer} has it` : 'Shared'}</small>;
  return (
    <li class={done ? 'done' : ''}>
      {solo ? (
        <span class="tick">
          <input id={boxId} type="checkbox" checked={done} disabled={byOther} aria-label={`${k.name}: packed`} onChange={(e) => onToggle(k, solo, e.currentTarget.checked)} />
        </span>
      ) : (
        <span class="tick" aria-hidden="true">{done ? '✅' : ''}</span>
      )}
      {solo ? (
        <div class="t">
          <label for={boxId}>
            <b>{k.name}</b>
            {sharedNote}
            {forSome && !who && <small>For {names}</small>}
          </label>
          {hasBags && <BagPick trip={trip} k={k} tid={solo} />}
        </div>
      ) : (
        <div class="t">
          <b>{k.name}</b>
          {sharedNote}
          {hasBags && (k.shared ? <BagPick trip={trip} k={k} tid="" /> : inBags && <small class="pk-inbags">🧳 {inBags}</small>)}
          {k.shared && packerId ? (
            <div class="pk-ticks">
              <label class="pk-tick on">
                <input type="checkbox" checked onChange={() => onToggle(k, packerId, false)} />
                {packer} has it
              </label>
            </div>
          ) : (
            <div class="pk-ticks" role="group" aria-label={k.shared ? `Who packs ${k.name} for everyone` : `Who has packed ${k.name}`}>
              {each.map((t) => (
                <label key={t.id} class={`pk-tick${k.packedBy.includes(t.id) ? ' on' : ''}`}>
                  <input type="checkbox" checked={k.packedBy.includes(t.id)} onChange={(e) => onToggle(k, t.id, e.currentTarget.checked)} />
                  {t.name}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      <button type="button" class="btn iconish" aria-label={`Edit ${k.name}`} onClick={onEdit}>✎</button>
    </li>
  );
}

/** Which bag an item goes in: a small picker that looks like a tag. */
function BagPick({ trip, k, tid }: { trip: Trip; k: PackingItem; tid: string }) {
  const cur = bagOf(k, tid);
  const many = trip.travellers.length > 1;
  const owners = trip.travellers.filter((p) => trip.packing.bags.some((b) => b.travellerId === p.id));
  const pick = (bagId: string) =>
    updateTrip(trip.id, (t) => { t.packing.items = t.packing.items.map((x) => (x.id === k.id ? setBag(x, tid, bagId) : x)); });
  const opts = (ownerId: string) =>
    trip.packing.bags.filter((b) => b.travellerId === ownerId).map((b) => <option key={b.id} value={b.id}>{bagName(trip, b)}</option>);
  return (
    <select class={`pk-bag${cur ? ' set' : ''}`} aria-label={`Which bag ${k.name} goes in`} value={cur} onChange={(e) => void pick(e.currentTarget.value)}>
      <option value="">{cur ? 'No bag yet' : '+ Bag'}</option>
      {many ? owners.map((p) => <optgroup key={p.id} label={`${p.name}’s bags`}>{opts(p.id)}</optgroup>) : owners.flatMap((p) => opts(p.id))}
    </select>
  );
}

function AddItem({ label, onAdd }: { label: string; onAdd: (names: string[]) => void }) {
  const [text, setText] = useState('');
  return (
    <form class="pk-add" onSubmit={(e) => { e.preventDefault(); const names = splitNames(text); if (names.length) { onAdd(names); setText(''); } }}>
      <input type="text" value={text} placeholder="e.g. hat, gloves" aria-label={`${label}. Use commas to add several.`} onInput={(e) => setText(e.currentTarget.value)} />
      <button class="ghost" type="submit">{label}</button>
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
      // Bag choices follow who needs it, and a shared item keeps one bag.
      const tidy = tidyBags({ ...k }, null);
      if (tidy.bagIds) k.bagIds = tidy.bagIds;
      else delete k.bagIds;
    });
    toast('Saved');
    onDone();
  };
  const remove = async () => {
    let at = -1;
    let gone: PackingItem | undefined;
    await updateTrip(trip.id, (t) => {
      at = t.packing.items.findIndex((x) => x.id === item.id);
      gone = t.packing.items[at];
      t.packing.items = t.packing.items.filter((x) => x.id !== item.id);
    });
    // Put it back where it was, ticks and bag included.
    const undo = () => updateTrip(trip.id, (t) => {
      if (!gone || t.packing.items.some((x) => x.id === gone!.id)) return;
      if (!t.packing.categories.includes(gone.category)) addCategory(t, gone.category);
      const back = tidyBags(gone, new Set(t.packing.bags.map((b) => b.id)));
      t.packing.items.splice(Math.min(Math.max(at, 0), t.packing.items.length), 0, back);
    });
    toast(`Removed “${item.name}”`, { label: 'Undo', run: () => void undo() });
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
          <label class={`pk-onefor${whoIds.length < 2 ? ' off' : shared ? ' on' : ''}`}>
            <input type="checkbox" checked={shared && whoIds.length >= 2} disabled={whoIds.length < 2} onChange={(e) => setShared(e.currentTarget.checked)} />
            <span>
              <b>One person packs it for everyone</b>
              <small>{whoIds.length < 2 ? 'Tick two or more names to use this.' : 'One tick covers everyone ticked above.'}</small>
            </span>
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
