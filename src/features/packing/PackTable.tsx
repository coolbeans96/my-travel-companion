import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PackingItem, Traveller, Trip } from '../../model/schema';
import { toast } from '../../ui/dialogs';
import {
  ANYONE, OWN, addCategory, categoriesOf, categoryEmoji, categoryLabel, categoryTones, countPacked, dropPerson, fullyPacked, initials, isPacked,
  needs, onList, packerChoice, reorder, setNeed, setPacked, setPacker, sharedPacker, sortItems, tidyBags, withPacker,
} from '../../logic/packing';
import { useHoldMove } from './useHoldMove';

export type SaveTrip = (fn: (t: Trip) => void) => Promise<void>;

interface Props {
  trip: Trip;
  /** One person's list, or everyone's. */
  person?: Traveller;
  /** What matches the words in the search box, or null when it's empty. */
  hits: PackingItem[] | null;
  /** Just added: shown in green. */
  fresh: string[];
  folded: string[];
  onFold: (cat: string) => void;
  save: SaveTrip;
}

/** The packing list as one table: who needs each item, and who has packed it. */
export function PackTable({ trip, person, hits, fresh, folded, onFold, save }: Props) {
  const people = trip.travellers;
  const me = person?.id ?? '';
  const [editing, setEditing] = useState('');
  // Sorted by person, the order is kept from when the heading was tapped, so a row never jumps away after a tick.
  const [sort, setSort] = useState<{ by: string; order: string[] }>({ by: 'cat', order: [] });
  const by = sort.by.startsWith('p:') && (me ? sort.by !== 'p:' + me : !people.some((p) => 'p:' + p.id === sort.by)) ? 'cat' : sort.by;

  const mine = trip.packing.items.filter((k) => !me || onList(k, me));
  // What someone packs for others is a group of its own, last on their list.
  const forOther = (k: PackingItem) => by === 'cat' && !!me && !needs(k, me);
  const groupOf = (k: PackingItem) => (forOther(k) ? 'for:' + k.travellerIds.join() : k.category);
  const list = by.startsWith('p:')
    ? [...mine.filter((k) => !sort.order.includes(k.id)), ...sort.order.flatMap((id) => mine.find((k) => k.id === id) ?? [])]
    : [...sortItems(trip, mine.filter((k) => !forOther(k)), by), ...mine.filter(forOther).sort((a, b) => (groupOf(a) < groupOf(b) ? -1 : groupOf(a) > groupOf(b) ? 1 : 0))];
  const rows = list.filter((k) => !hits || hits.includes(k) || k.id === editing);
  const open = rows.some((k) => k.id === editing);
  const wide = !me && people.length > 2;
  const cols = me ? 3 : 2 + people.length * 2;

  const box = useRef<HTMLDivElement>(null);
  const busy = useHoldMove(box, {
    canMove: () => {
      const why = hits ? 'Clear the search box first, then move things'
        : by !== 'cat' ? 'Tap the Category heading first, then move things'
          : open ? 'Save or cancel your edit first, then move things' : '';
      if (why) toast(why);
      return !why;
    },
    onMove: (cat, keys, key) => void move(cat, keys, key),
  });

  const move = async (cat: boolean, keys: string[], key: string) => {
    const put = (order: string[]) => (t: Trip) => {
      if (cat) t.packing.categories = reorder(categoriesOf(t), order, (c) => c);
      else t.packing.items = reorder(t.packing.items, order, (k) => k.id);
    };
    const was = cat ? categoriesOf(trip).filter((c) => keys.includes(c)) : trip.packing.items.filter((k) => keys.includes(k.id)).map((k) => k.id);
    const name = cat ? categoryLabel(key) : trip.packing.items.find((k) => k.id === key)?.name;
    await save(put(keys));
    if (!name) return; // removed on another phone meanwhile
    toast(`Moved “${name}”`, { label: 'Undo', run: () => void save(put(was)) });
  };

  /** `order` is everyone on the trip now, which may have changed since the screen was drawn. */
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '';
  const namesOf = (k: PackingItem, not = '') => people.filter((p) => needs(k, p.id) && p.id !== not).map((p) => p.name).join(' and ');
  const change = (id: string, fn: (k: PackingItem, order: string[]) => PackingItem) =>
    save((t) => {
      const order = t.travellers.map((p) => p.id);
      t.packing.items = t.packing.items.map((k) => (k.id === id ? fn(k, order) : k));
    });
  const pack = (k: PackingItem, tid: string, on: boolean) => void change(k.id, (x) => setPacked(x, tid, on));
  // The box handed over turns into a tick box in the same spot: the second tap of a double tap isn't a tick.
  const gave = useRef({ id: '', at: 0 });
  const justGave = (k: PackingItem) => gave.current.id === k.id && Date.now() - gave.current.at < 400;
  /** Hand one person's item to someone else, or back. Never something that's packed: that would lose the tick. */
  const give = async (k: PackingItem, to: string) => {
    let was = '';
    let now: PackingItem | undefined;
    let found = false;
    await change(k.id, (x, order) => {
      found = true;
      was = packerChoice(x);
      now = x.packedBy.length ? undefined : setPacker(x, order, to);
      return now ?? x;
    });
    if (!now) return toast(`${k.name} is ${found ? 'already packed' : 'no longer on the list'}`);
    const packer = now.packer ?? now.travellerIds[0];
    toast(`${nameOf(packer)} packs ${k.name}${now.packer ? ' for ' + namesOf(now) : ''}`, { label: 'Undo', run: () => void give(k, was) });
  };
  const need = async (k: PackingItem, p: Traveller, on: boolean) => {
    if (on) return void (await change(k.id, (x, order) => setNeed(x, order, p.id, true) ?? x));
    let was: PackingItem | null = null;
    let after = '';
    let cleared = false;
    const state = (x: PackingItem) => JSON.stringify([packerChoice(x), x.packedBy]);
    await change(k.id, (x, order) => {
      const next = setNeed(x, order, p.id, false);
      was = next && x;
      after = state(next ?? x);
      cleared = x.packer ? x.packedBy.length > 0 && !next?.packedBy.length : x.packedBy.includes(p.id);
      return next ?? x;
    });
    const old = was as PackingItem | null;
    if (!old) return toast('Someone has to need it. Tap the item to remove it.');
    const ticked = !old.packer && old.packedBy.includes(p.id);
    // Only this person comes back: anything changed since is kept.
    const undo = () => change(k.id, (x, order) => {
      if (!order.includes(p.id)) return x;
      const back = setNeed(x, order, p.id, true) ?? x;
      if (old.packer && state(x) === after) return withPacker({ ...back, packedBy: old.packedBy.filter((id) => order.includes(id)) }, order, old.packer);
      if (old.packer || x.packer) return back;
      const shared = old.shared && back.travellerIds.length > 1;
      const packedBy = ticked && !(shared && back.packedBy.length) ? [...back.packedBy, p.id] : back.packedBy;
      return tidyBags({ ...back, shared, packedBy: order.filter((id) => packedBy.includes(id)), bagIds: { ...old.bagIds, ...back.bagIds } }, null);
    });
    toast(`${p.name} no longer needs ${k.name}${!cleared ? '' : old.packer ? '. The tick is cleared' : '. Their tick is cleared'}`, { label: 'Undo', run: () => void undo() });
  };

  useEffect(() => {
    if (editing) box.current?.querySelector('.pk-edit')?.scrollIntoView({ block: 'nearest' });
  }, [editing]);
  useEffect(() => { setEditing(''); box.current?.scrollTo(0, 0); }, [me]);

  const focusOn = useRef('');
  useEffect(() => {
    if (!focusOn.current || document.activeElement !== document.body) return;
    box.current?.querySelector<HTMLElement>(`tr[data-i="${CSS.escape(focusOn.current)}"] td.pack input`)?.focus();
    focusOn.current = '';
  });

  const fold = (c: string) => {
    if (open && trip.packing.items.some((k) => k.id === editing && k.category === c)) return toast('Save or cancel your edit first');
    onFold(c);
  };

  // While a row is being moved the table stays exactly as it is, even if a change arrives from another phone.
  const last = useRef<VNode | null>(null);
  if (busy.current && last.current) return last.current;

  const tones = categoryTones(categoriesOf(trip));
  const short = initials(people.map((p) => p.name));
  const byCat = by === 'cat';
  const canFold = byCat && !hits;
  const shut = (k: PackingItem) => canFold && folded.includes(groupOf(k));
  const joins = (a?: PackingItem, b?: PackingItem) => byCat && !!a && !!b && groupOf(a) === groupOf(b) && a.id !== editing && b.id !== editing;
  const heading = (id: string, label: string, say?: string) => (
    <button type="button" aria-pressed={by === id} aria-label={say}
      onClick={() => { setSort({ by: id, order: id.startsWith('p:') ? sortItems(trip, trip.packing.items, id).map((k) => k.id) : [] }); box.current?.scrollTo({ top: 0 }); }}>
      {label}
    </button>
  );
  const left = (p: Traveller) => `Show what ${p.name} still has to pack first`;
  const catName = (c: string) => <><span class="pk-em" aria-hidden="true">{categoryEmoji(c)}</span>{categoryLabel(c)}</>;

  const row = (k: PackingItem, i: number) => {
    const c = groupOf(k);
    if (shut(k)) {
      if (rows[i - 1] && groupOf(rows[i - 1]) === c) return null;
      const n = countPacked(mine.filter((x) => groupOf(x) === c), me);
      const full = n.done === n.total;
      return (
        <tr key={'c-' + c} class="fold-row last" data-c={c} data-tone={tones.get(c)}>
          <td colSpan={cols}>
            <button type="button" data-cat aria-expanded={false} onClick={() => fold(c)}>
              <i aria-hidden="true">▸</i>{catName(c)}
              <span class={`n${full ? ' full' : ''}`}>{full ? '✓ All packed' : `${n.done} of ${n.total} packed`}</span>
            </button>
          </td>
        </tr>
      );
    }
    if (k.id === editing) {
      return (
        <tr key={'e-' + k.id} class="last">
          <td colSpan={cols}><ItemEditor trip={trip} item={k} save={save} onDone={() => setEditing('')} /></td>
        </tr>
      );
    }
    let run = 0;
    if (!joins(rows[i - 1], k)) for (run = 1; joins(rows[i + run - 1], rows[i + run]);) run++;
    const packer = sharedPacker(k);
    const packerName = nameOf(packer);
    // One person's item, not packed yet, on a trip for two: one tap hands it over. With more people the form does it.
    const quick = people.length === 2 && k.travellerIds.length === 1 && !k.packedBy.length;
    const cell = (p: Traveller) => {
      if (k.packer ? k.packer === p.id : needs(k, p.id) && (!packer || packer === p.id)) {
        return (
          <label>
            <input type="checkbox" checked={k.packer ? done : k.packedBy.includes(p.id)} aria-label={`${k.name}: packed by ${p.name}`} onClick={(e) => { if (justGave(k)) e.preventDefault(); }} onChange={(e) => pack(k, p.id, e.currentTarget.checked)} />
          </label>
        );
      }
      if (quick) {
        return (
          <button type="button" class="give" onClick={(e) => {
            if (justGave(k)) return;
            gave.current = { id: k.id, at: Date.now() };
            // With a keyboard: on to the tick box that takes its place in the row.
            if (e.detail === 0) focusOn.current = k.id;
            void give(k, k.packer ? OWN : p.id);
          }} aria-label={k.packer ? `${nameOf(k.packer)} packs ${k.name}. Give it back to ${p.name}` : `${p.name} packs ${k.name} for ${namesOf(k)}`}>
            <span aria-hidden="true">{k.packer ? short[people.findIndex((x) => x.id === k.packer)] : '+'}</span>
          </button>
        );
      }
      if (!needs(k, p.id)) return null;
      if (k.packer) return <span class="na"><b aria-hidden="true">{short[people.findIndex((x) => x.id === k.packer)]}</b><span class="sr-only">{nameOf(k.packer)} packs it</span></span>;
      return <span class="na"><span aria-hidden="true">–</span><span class="sr-only">{packerName} has it</span></span>;
    };
    const note = !k.packer ? (k.shared ? `Shared${me && packer && packer !== me ? `, ${packerName} has it` : ''}` : '')
      : !me || forOther(k) ? ''
        : k.packer !== me ? `${nameOf(k.packer)} packs it`
          : `${needs(k, me) ? 'Also for' : 'For'} ${namesOf(k, me)}`;
    const done = me ? isPacked(k, me) : fullyPacked(k);
    const cls = [done && 'done', fresh.includes(k.id) && 'new', byCat && !joins(k, rows[i + 1]) && 'last'].filter(Boolean).join(' ');
    return (
      <tr key={k.id} class={cls} data-c={c} data-i={k.id} data-tone={forOther(k) ? 'for' : tones.get(c)}>
        {run > 0 && (
          <td key="cat" class={`cat${byCat ? ' run' : ''}`} rowSpan={run}>
            {forOther(k) ? <div><span class="pk-em" aria-hidden="true">🎁</span>For {namesOf(k)}</div> : canFold
              ? <button type="button" data-cat aria-expanded onClick={() => fold(c)}>{catName(c)} <span aria-hidden="true">▾</span></button>
              : <div>{catName(c)}</div>}
          </td>
        )}
        <td key="item" class="item">
          <button type="button" data-item={forOther(k) ? undefined : true} aria-label={`Edit ${k.name}`} onClick={() => setEditing(k.id)}>
            <span>{k.name}</span>
            {note && <small>{note}</small>}
          </button>
        </td>
        {person ? (
          <td key="one" class="pack one">
            <label>
              <input type="checkbox" checked={done} disabled={k.packer ? k.packer !== me : !!packer && packer !== me} aria-label={`${k.name}: packed by ${person.name}`} onChange={(e) => pack(k, me, e.currentTarget.checked)} />
            </label>
          </td>
        ) : (
          <>
            {people.map((p, j) => (
              <td key={'n-' + p.id} class="need">
                <label>
                  <input type="checkbox" checked={needs(k, p.id)} aria-label={`${k.name}: needed by ${p.name}`} onChange={(e) => void need(k, p, e.currentTarget.checked)} />
                  <span class="pk-av" aria-hidden="true">{short[j]}</span>
                </label>
              </td>
            ))}
            {people.map((p, j) => (
              <td key={'p-' + p.id} class={`pack${j ? '' : ' split'}`}>
                {cell(p)}
              </td>
            ))}
          </>
        )}
      </tr>
    );
  };

  return (last.current = (
    <>
      <div class={`pt${wide ? ' wide' : ''}`} ref={box} style={{ '--n': people.length, '--th': me ? '45px' : '73px' }}>
        {rows.length > 0 ? (
          <table aria-label="Packing list">
            <colgroup>
              <col class="k-c" /><col />
              {me ? <col class="k-one" /> : people.flatMap((p) => [<col key={p.id} class="k-t" />, <col key={p.id + '2'} class="k-t" />])}
            </colgroup>
            <thead>
              {person ? (
                <tr key="one">
                  <th>{heading('cat', 'Category')}</th>
                  <th class="item">{heading('item', 'Item')}</th>
                  <th class="one">{heading('p:' + me, 'Packed', left(person))}</th>
                </tr>
              ) : (
                <>
                  <tr key="a">
                    <th rowSpan={2} class="tall">{heading('cat', 'Category')}</th>
                    <th rowSpan={2} class="item tall">{heading('item', 'Item')}</th>
                    <th colSpan={people.length} class="g">Needed by</th>
                    <th colSpan={people.length} class="g split">Packed by</th>
                  </tr>
                  <tr key="b">
                    {people.map((p, j) => <th key={'n-' + p.id} class="p" aria-label={p.name}>{short[j]}</th>)}
                    {people.map((p, j) => <th key={'p-' + p.id} class={`p${j ? '' : ' split'}`}>{heading('p:' + p.id, short[j], left(p))}</th>)}
                  </tr>
                </>
              )}
            </thead>
            <tbody>{rows.map(row)}</tbody>
          </table>
        ) : (
          <p class="pt-none">
            {!hits ? 'Add your first item above.' : person && people.length > 1 ? `Not on ${person.name}’s list. Tap Add to put it on.` : 'Not on the list yet. Tap Add to put it on.'}
          </p>
        )}
      </div>
    </>
  ));
}

function ItemEditor({ trip, item, save, onDone }: { trip: Trip; item: PackingItem; save: SaveTrip; onDone: () => void }) {
  // Null until changed here: only what was changed is saved, so a change from another phone isn't undone.
  const [newName, setName] = useState<string | null>(null);
  const [newCat, setCat] = useState<string | null>(null);
  const [newBy, setBy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const busy = useRef(false);
  const name = newName ?? item.name;
  const cat = newCat ?? item.category;
  const by = newBy ?? packerChoice(item);
  const several = item.travellerIds.length > 1;
  const submit = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Give the item a name.');
    let lost = false;
    await save((t) => {
      t.packing.items = t.packing.items.map((k) => {
        if (k.id !== item.id) return k;
        const next = newBy === null ? k : setPacker(k, t.travellers.map((p) => p.id), newBy);
        lost = next.packedBy.length < k.packedBy.length && !(next.shared && next.packedBy.length);
        return tidyBags({ ...next, name: (newName ?? k.name).trim().slice(0, 120), category: newCat ?? k.category }, null);
      });
      // Someone may have removed the category meanwhile.
      if (newCat && !t.packing.categories.includes(newCat)) t.packing.categories.push(newCat);
    });
    toast(lost ? 'Saved. A tick is cleared, as who packs it changed' : 'Saved');
    onDone();
  };
  const remove = async () => {
    if (busy.current) return; // a double tap
    busy.current = true;
    let at = -1;
    let gone: PackingItem | undefined;
    await save((t) => {
      at = t.packing.items.findIndex((x) => x.id === item.id);
      gone = t.packing.items[at];
      t.packing.items = t.packing.items.filter((x) => x.id !== item.id);
    }).finally(() => { busy.current = false; });
    // Put it back where it was, ticks included.
    const undo = () => save((t) => {
      if (!gone || t.packing.items.some((x) => x.id === gone!.id)) return;
      const here = gone.packer && !t.travellers.some((p) => p.id === gone!.packer) ? dropPerson(gone, gone.packer) : gone;
      const back = tidyBags({ ...here, category: addCategory(t, gone.category) }, new Set(t.packing.bags.map((b) => b.id)));
      t.packing.items.splice(Math.min(Math.max(at, 0), t.packing.items.length), 0, back);
    });
    toast(`Removed “${item.name}”${several ? ' for everyone' : ''}`, { label: 'Undo', run: () => void undo() });
    onDone();
  };
  return (
    <form class="editor pk-edit" onSubmit={submit} noValidate aria-label={`Edit ${item.name}`}>
      <div class="row2">
        <div class="field">
          <label for={`pe-n-${item.id}`}>Item</label>
          <input id={`pe-n-${item.id}`} type="text" value={name} maxLength={120} onInput={(e) => setName(e.currentTarget.value)} />
        </div>
        <div class="field">
          <label for={`pe-c-${item.id}`}>Category</label>
          <CategorySelect id={`pe-c-${item.id}`} trip={trip} value={cat} onPick={setCat} />
        </div>
      </div>
      {trip.travellers.length > 1 && <PackerPicker trip={trip} item={item} value={by} onPick={setBy} />}
      <p class="err" role="alert">{err}</p>
      <div class="btnrow">
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        <button class="danger" type="button" style="margin-left:auto" onClick={remove}>Remove</button>
      </div>
    </form>
  );
}

/** "Who packs it?": each their own, anyone, or one person by name. */
function PackerPicker({ trip, item, value, onPick }: { trip: Trip; item: PackingItem; value: string; onPick: (by: string) => void }) {
  const people = trip.travellers;
  const short = initials(people.map((p) => p.name));
  const needers = people.filter((p) => needs(item, p.id));
  const only = needers.length === 1 ? needers[0] : null;
  const options = [
    ...(only ? [] : [{ id: OWN, label: 'Each their own' }, { id: ANYONE, label: 'Anyone' }]),
    ...[...people].sort((a, b) => Number(b === only) - Number(a === only)).map((p) => ({ id: p.id, label: p.name, av: short[people.indexOf(p)] })),
  ];
  // What was picked may not fit any more: who needs it, or who's on the trip, can change on another phone.
  const known = value === OWN || value === ANYONE || people.some((p) => p.id === value) ? value : packerChoice(item);
  const on = only && (known === OWN || known === ANYONE) ? only.id : known;
  const packer = people.find((p) => p.id === on && p !== only);
  const says = packer ? `On ${packer.name}’s list, and ${only ? `${only.name} sees “${packer.name} packs it”` : 'one tick does it for everyone'}.`
    : on === ANYONE ? 'Whoever packs it ticks it, for everyone.' : only ? `${only.name} packs it.` : 'Each person has a box to tick.';
  return (
    <fieldset class="pk-by">
      <legend>Who packs it?</legend>
      <div>
        {options.map((o) => (
          <label key={o.id || 'own'}>
            <input type="radio" name={'by-' + item.id} checked={o.id === on} onChange={() => onPick(o.id)} />
            {'av' in o && <span class="pk-av" aria-hidden="true">{o.av}</span>}
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      <p aria-live="polite">{says}</p>
    </fieldset>
  );
}

export function CategorySelect({ trip, value, onPick, id, label }: { trip: Trip; value: string; onPick: (c: string) => void; id?: string; label?: string }) {
  return (
    <select id={id} aria-label={label} value={value} onChange={(e) => onPick(e.currentTarget.value)}>
      {[...new Set([...categoriesOf(trip), value])].map((c) => <option key={c} value={c}>{categoryEmoji(c)} {categoryLabel(c)}</option>)}
    </select>
  );
}
