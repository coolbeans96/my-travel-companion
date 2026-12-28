import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PackingItem, Traveller, Trip } from '../../model/schema';
import { toast } from '../../ui/dialogs';
import {
  addCategory, categoriesOf, categoryEmoji, categoryLabel, categoryTones, countPacked, fullyPacked, initials, isPacked,
  needs, reorder, setNeed, setPacked, sharedPacker, sortItems, tidyBags,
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

  const mine = trip.packing.items.filter((k) => !me || needs(k, me));
  const list = by.startsWith('p:')
    ? [...mine.filter((k) => !sort.order.includes(k.id)), ...sort.order.flatMap((id) => mine.find((k) => k.id === id) ?? [])]
    : sortItems(trip, mine, by);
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
  const change = (id: string, fn: (k: PackingItem, order: string[]) => PackingItem) =>
    save((t) => {
      const order = t.travellers.map((p) => p.id);
      t.packing.items = t.packing.items.map((k) => (k.id === id ? fn(k, order) : k));
    });
  const pack = (k: PackingItem, tid: string, on: boolean) => void change(k.id, (x) => setPacked(x, tid, on));
  const need = async (k: PackingItem, p: Traveller, on: boolean) => {
    if (on) return void (await change(k.id, (x, order) => setNeed(x, order, p.id, true) ?? x));
    let was: PackingItem | null = null;
    await change(k.id, (x, order) => {
      const next = setNeed(x, order, p.id, false);
      was = next && x;
      return next ?? x;
    });
    const old = was as PackingItem | null;
    if (!old) return toast('Someone has to need it. Tap the item to remove it.');
    const ticked = old.packedBy.includes(p.id);
    // Only this person comes back: anything changed since is kept.
    const undo = () => change(k.id, (x, order) => {
      if (!order.includes(p.id)) return x;
      const back = setNeed(x, order, p.id, true) ?? x;
      const shared = old.shared && back.travellerIds.length > 1;
      const packedBy = ticked && !(shared && back.packedBy.length) ? [...back.packedBy, p.id] : back.packedBy;
      return tidyBags({ ...back, shared, packedBy: order.filter((id) => packedBy.includes(id)), bagIds: { ...old.bagIds, ...back.bagIds } }, null);
    });
    toast(`${p.name} no longer needs ${k.name}${ticked ? '. Their tick is cleared' : ''}`, { label: 'Undo', run: () => void undo() });
  };

  useEffect(() => {
    if (editing) box.current?.querySelector('.pk-edit')?.scrollIntoView({ block: 'nearest' });
  }, [editing]);
  useEffect(() => { setEditing(''); box.current?.scrollTo(0, 0); }, [me]);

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
  const shut = (k: PackingItem) => canFold && folded.includes(k.category);
  const joins = (a?: PackingItem, b?: PackingItem) => byCat && !!a && !!b && a.category === b.category && a.id !== editing && b.id !== editing;
  const heading = (id: string, label: string, say?: string) => (
    <button type="button" aria-pressed={by === id} aria-label={say}
      onClick={() => { setSort({ by: id, order: id.startsWith('p:') ? sortItems(trip, trip.packing.items, id).map((k) => k.id) : [] }); box.current?.scrollTo({ top: 0 }); }}>
      {label}
    </button>
  );
  const left = (p: Traveller) => `Show what ${p.name} still has to pack first`;
  const catName = (c: string) => <><span class="pk-em" aria-hidden="true">{categoryEmoji(c)}</span>{categoryLabel(c)}</>;

  const row = (k: PackingItem, i: number) => {
    const c = k.category;
    if (shut(k)) {
      if (rows[i - 1]?.category === c) return null;
      const n = countPacked(mine.filter((x) => x.category === c), me);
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
    const packerName = people.find((p) => p.id === packer)?.name ?? '';
    const done = me ? isPacked(k, me) : fullyPacked(k);
    const cls = [done && 'done', fresh.includes(k.id) && 'new', byCat && !joins(k, rows[i + 1]) && 'last'].filter(Boolean).join(' ');
    return (
      <tr key={k.id} class={cls} data-c={c} data-i={k.id} data-tone={tones.get(c)}>
        {run > 0 && (
          <td key="cat" class={`cat${byCat ? ' run' : ''}`} rowSpan={run}>
            {canFold
              ? <button type="button" data-cat aria-expanded onClick={() => fold(c)}>{catName(c)} <span aria-hidden="true">▾</span></button>
              : <div>{catName(c)}</div>}
          </td>
        )}
        <td key="item" class="item">
          <button type="button" data-item aria-label={`Edit ${k.name}`} onClick={() => setEditing(k.id)}>
            <span>{k.name}</span>
            {k.shared && <small>Shared{me && packer && packer !== me ? `, ${packerName} has it` : ''}</small>}
          </button>
        </td>
        {person ? (
          <td key="one" class="pack one">
            <label>
              <input type="checkbox" checked={done} disabled={!!packer && packer !== me} aria-label={`${k.name}: packed by ${person.name}`} onChange={(e) => pack(k, me, e.currentTarget.checked)} />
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
                {!needs(k, p.id) ? null : packer && packer !== p.id ? (
                  <span class="na"><span aria-hidden="true">–</span><span class="sr-only">{packerName} has it</span></span>
                ) : (
                  <label>
                    <input type="checkbox" checked={k.packedBy.includes(p.id)} aria-label={`${k.name}: packed by ${p.name}`} onChange={(e) => pack(k, p.id, e.currentTarget.checked)} />
                  </label>
                )}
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
  const [newShared, setShared] = useState<boolean | null>(null);
  const [err, setErr] = useState('');
  const busy = useRef(false);
  const name = newName ?? item.name;
  const cat = newCat ?? item.category;
  const shared = newShared ?? item.shared;
  const several = item.travellerIds.length > 1;
  const submit = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Give the item a name.');
    await save((t) => {
      t.packing.items = t.packing.items.map((k) => {
        if (k.id !== item.id) return k;
        const one = (newShared ?? k.shared) && k.travellerIds.length > 1;
        return tidyBags({ ...k, name: (newName ?? k.name).trim().slice(0, 120), category: newCat ?? k.category, shared: one, packedBy: one ? k.packedBy.slice(0, 1) : k.packedBy }, null);
      });
      // Someone may have removed the category meanwhile.
      if (newCat && !t.packing.categories.includes(newCat)) t.packing.categories.push(newCat);
    });
    toast('Saved');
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
      const back = tidyBags({ ...gone, category: addCategory(t, gone.category) }, new Set(t.packing.bags.map((b) => b.id)));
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
      {several && (
        <label class={`pk-onefor${shared ? ' on' : ''}`}>
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.currentTarget.checked)} />
          <span>
            <b>One person packs it for everyone</b>
            <small>One tick covers everyone who needs it.</small>
          </span>
        </label>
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

export function CategorySelect({ trip, value, onPick, id, label }: { trip: Trip; value: string; onPick: (c: string) => void; id?: string; label?: string }) {
  return (
    <select id={id} aria-label={label} value={value} onChange={(e) => onPick(e.currentTarget.value)}>
      {[...new Set([...categoriesOf(trip), value])].map((c) => <option key={c} value={c}>{categoryEmoji(c)} {categoryLabel(c)}</option>)}
    </select>
  );
}
