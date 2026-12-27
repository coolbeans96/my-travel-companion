import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ShoppingItem, Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { toast } from '../../ui/dialogs';
import { TripMap } from '../../ui/map/TripMap';
import type { MapPoint } from '../../ui/map/types';
import { useFormPage } from '../../ui/useFormPage';
import { daysForArea } from '../../logic/places';
import { areaName } from '../../logic/itinerary';
import { newShoppingItem, rulesFor, shopGroups, shopLink, shopPlace } from '../../logic/shopping';
import { tripHref } from '../../router';
import { ItemEditor } from './ItemEditor';
import { saveShopping } from './save';

const ext = { target: '_blank', rel: 'noopener' } as const;

const VIEWS = [['all', 'List'], ['area', 'Area'], ['shop', 'Shop'], ['map', 'Map']] as const;
type View = (typeof VIEWS)[number][0];

/** Ideas shown before "more ideas". */
const FEW = 3;

/** `sub` is the id of the item being edited, or 'new'. The form has its own address: see useFormPage. */
export function Shopping({ trip, sub = '' }: { trip: Trip; sub?: string }) {
  const [text, setText] = useState('');
  const typedName = useRef('');
  const [allIdeas, setAllIdeas] = useState(false);
  const [view, setView] = useState<View>(() => {
    const v = localStorage.getItem('tc.shopview2');
    return VIEWS.find(([id]) => id === v)?.[0] ?? 'all';
  });
  const people = trip.travellers;
  const [who, setWho] = useState<string>(() => {
    const s = localStorage.getItem('tc.shopwho.' + trip.id) ?? '';
    return people.some((p) => p.id === s) ? s : '';
  });
  // The item as it was when the form opened: it stays open if someone else deletes it meanwhile.
  const held = useRef<ShoppingItem | null>(null);
  /** The item being added, not on the list until it's saved. */
  const draft = useRef<ShoppingItem | null>(null);
  if (sub === 'new') draft.current ??= newShoppingItem(trip, '', who ? [who] : []);
  else draft.current = null;
  if (held.current?.id !== sub) held.current = trip.shopping.items.find((i) => i.id === sub) ?? null;
  const editing = draft.current ?? held.current;
  // The form has the name now: opening another one later starts afresh.
  useEffect(() => { if (sub === 'new') typedName.current = ''; }, [sub]);
  const page = useFormPage({ open: editing ? sub : '', home: tripHref(trip.id, 'shopping'), what: 'this item' });
  const edit = (id: string) => page.enter(tripHref(trip.id, 'shopping', id));
  if (editing) return <ItemEditor key={sub} trip={trip} item={editing} isNew={sub === 'new'} typedName={typedName.current} onDone={page.close} onDirty={page.onDirty} />;

  const pickWho = (id: string) => {
    setWho(id);
    try { localStorage.setItem('tc.shopwho.' + trip.id, id); } catch { /* fine */ }
  };
  const pickView = (v: View) => {
    setView(v);
    try { localStorage.setItem('tc.shopview2', v); } catch { /* not saved: fine */ }
  };
  // A person's view shows their own items and everyone's.
  const items = trip.shopping.items.filter((i) => !who || !i.forIds.length || i.forIds.includes(who));
  const open = items.filter((i) => !i.done);
  const bought = items.filter((i) => i.done);
  const have = new Set(items.map((i) => i.name.toLowerCase()));
  const ideas = trip.shopping.ideas.filter((x) => !have.has(x.name.toLowerCase()));

  /** What was typed goes into the whole form, to add its shop and the rest. */
  const addWithForm = () => {
    typedName.current = text.trim().slice(0, 120);
    setText('');
    page.enter(tripHref(trip.id, 'shopping', 'new'));
  };
  /** An idea is added with one tap. */
  const add = async (name: string) => {
    const n = name.trim();
    if (!n) return;
    const item = newShoppingItem(trip, n, who ? [who] : []);
    await saveShopping(trip.id, (t) => { t.shopping.items.push(item); });
    const r = rulesFor(trip, item)[0];
    toast(r ? `Added. ${r.text}` : 'Added');
  };
  const toggle = (id: string, done: boolean) =>
    updateTrip(trip.id, (t) => {
      const it = t.shopping.items.find((x) => x.id === id);
      if (it) it.done = done;
    });
  const list = (its: ShoppingItem[], within: Within = {}) => (
    <ul class="shlist">
      {its.map((it) => <ItemRow key={it.id} trip={trip} it={it} within={within} onToggle={toggle} onEdit={() => edit(it.id)} />)}
    </ul>
  );

  return (
    <section aria-labelledby="sh-h">
      <div class="dayhero sh-hero">
        <div class="sh-title">
          <Bag full={items.length ? bought.length / items.length : 0} />
          <div>
            <h2 class="sec" id="sh-h">Shopping</h2>
            <p class="meta" role="status">
              {!items.length ? 'Nothing on your list yet' : !open.length ? 'All bought' : `${open.length} to buy${bought.length ? `, ${bought.length} bought` : ''}`}
            </p>
          </div>
        </div>
        {people.length > 1 && (
          <div class="sh-people" role="group" aria-label="Whose list">
            <button type="button" class="chip" aria-pressed={who === ''} onClick={() => pickWho('')}>Everyone</button>
            {people.map((p) => (
              <button key={p.id} type="button" class="chip" aria-pressed={who === p.id} onClick={() => pickWho(p.id)}>{p.name}</button>
            ))}
          </div>
        )}
        <form class="addrow sh-add" onSubmit={(e) => { e.preventDefault(); addWithForm(); }}>
          <input
            type="text"
            value={text}
            placeholder={who ? `Add to ${people.find((p) => p.id === who)?.name}’s list` : 'Add something to buy'}
            aria-label="Something to buy"
            onInput={(e) => setText(e.currentTarget.value)}
          />
          <button class="primary" type="submit">Add</button>
        </form>
      </div>
      {ideas.length > 0 && (
        <div class="sh-ideas" role="group" aria-label="Ideas">
          {(allIdeas ? ideas : ideas.slice(0, FEW)).map((x) => <button key={x.name} type="button" onClick={() => add(x.name)}>+ {x.name}</button>)}
          {ideas.length > FEW && (
            <button type="button" class="more" aria-expanded={allIdeas} onClick={() => setAllIdeas(!allIdeas)}>
              {allIdeas ? 'Fewer ideas' : `${ideas.length - FEW} more idea${ideas.length - FEW > 1 ? 's' : ''}`}
            </button>
          )}
        </div>
      )}

      {open.length > 0 ? (
        <>
          <div class="sh-views" role="group" aria-label="Show">
            {VIEWS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => pickView(id)}>{label}</button>
            ))}
          </div>
          {view === 'all' ? list(open)
            : view === 'area' ? <ByArea trip={trip} open={open} list={list} />
              : view === 'shop' ? <ByShop trip={trip} open={open} list={list} />
                : <OnMap trip={trip} open={open} list={list} />}
        </>
      ) : !items.length && (
        <p class="placeholder">Add gifts, snacks and things to pick up, with the shops that sell them. They show on the days you’re nearby.</p>
      )}

      {bought.length > 0 && (
        <details class="sh-bought">
          <summary>Bought ({bought.length})</summary>
          {list(bought)}
        </details>
      )}
    </section>
  );
}

/** The bag in the header: it fills up as things are bought. */
function Bag({ full }: { full: number }) {
  return (
    <span class="ic sh-bag" data-tab="shopping" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <clipPath id="sh-bag"><path d="M5.5 8h13l1 12h-15z" /></clipPath>
        <g clip-path="url(#sh-bag)"><rect x="4" y="8" width="16" height="12" style={{ transform: `translateY(${12 * (1 - full)}px)` }} /></g>
        <path d="M5.5 8h13l1 12h-15z" />
        <path d="M9 8V7a3 3 0 0 1 6 0v1" />
      </svg>
    </span>
  );
}

/** What the heading above already says, so the row needn't. */
interface Within { areaId?: string; shopKey?: string }
type ListOf = (items: ShoppingItem[], within?: Within) => preact.JSX.Element;
interface ViewProps { trip: Trip; open: ShoppingItem[]; list: ListOf }

/** Items by area, in the trip's area order; items with no area at the end. */
function ByArea({ trip, open, list }: ViewProps) {
  const groups = trip.areas.map((a) => ({ a, its: open.filter((i) => i.areaIds.includes(a.id)) })).filter((g) => g.its.length);
  const loose = open.filter((i) => !i.areaIds.some((a) => trip.areas.some((x) => x.id === a)));
  return (
    <>
      {groups.map(({ a, its }) => {
        const days = daysForArea(trip, a.id);
        return (
          <div class="sh-group" key={a.id}>
            <h3>
              {a.name}
              {days.length > 0 && <span class="days">Day {days.join(', ')}</span>}
            </h3>
            {a.shopHint && <p class="hint">{a.shopHint}</p>}
            {list(its, { areaId: a.id })}
          </div>
        );
      })}
      {loose.length > 0 && (
        <div class="sh-group">
          <h3>No area yet</h3>
          <p class="hint">Add a shop, or pick an area with ✎, to see these on the right days.</p>
          {list(loose)}
        </div>
      )}
    </>
  );
}

function ByShop({ trip, open, list }: ViewProps) {
  const { groups, loose } = shopGroups(trip, open);
  return (
    <>
      {groups.map((g) => (
        <div class="sh-group" key={g.key}>
          <h3>
            <a href={shopLink(trip, g.shop)} {...ext}>{g.name}</a>
            {g.place?.areaId && <span class="where">{areaName(trip, g.place.areaId)}</span>}
          </h3>
          {list(g.items, { shopKey: g.key })}
        </div>
      ))}
      {loose.length > 0 && (
        <div class="sh-group">
          <h3>No shop yet</h3>
          {list(loose)}
        </div>
      )}
    </>
  );
}

/** A pin per shop, with how many things to buy there. Tap one to see them below. */
function OnMap({ trip, open, list }: ViewProps) {
  const [picked, setPicked] = useState('');
  const pinned = shopGroups(trip, open).groups.filter((g) => g.place && g.place.lat !== null && g.place.lng !== null);
  const sel = pinned.find((g) => g.key === picked) ?? pinned[0];
  const points = useMemo<MapPoint[]>(
    () => pinned.map((g) => ({
      id: g.key,
      lat: g.place!.lat!,
      lng: g.place!.lng!,
      kind: 'stop',
      title: `${g.name}: ${g.items.length} to buy`,
      badge: String(g.items.length),
      color: g === sel ? '#c8302a' : '#1d4e89',
    })),
    [trip, open.map((i) => i.id).join(), sel?.key],
  );
  const on = new Set(pinned.flatMap((g) => g.items));
  const off = open.filter((i) => !on.has(i)).length;
  return (
    <>
      <TripMap points={points} label="Map of shops" height={280} empty="None of your shops has a pin yet. Add a shop from Places with ✎, or paste its Google Maps link." onSelect={setPicked} />
      {sel && (
        <div class="sh-group sh-sel" aria-live="polite">
          <h3>
            <a href={shopLink(trip, sel.shop)} {...ext}>{sel.name}</a>
            {sel.place?.areaId && <span class="where">{areaName(trip, sel.place.areaId)}</span>}
          </h3>
          {list(sel.items, { shopKey: sel.key })}
        </div>
      )}
      {sel && off > 0 && <p class="hint">{off} not on the map. Give {off > 1 ? 'them' : 'it'} a shop with a pin to show {off > 1 ? 'them' : 'it'} here.</p>}
    </>
  );
}

function ItemRow({ trip, it, within, onToggle, onEdit }: { trip: Trip; it: ShoppingItem; within: Within; onToggle: (id: string, d: boolean) => void; onEdit: () => void }) {
  const tip = !it.shops.length ? rulesFor(trip, it)[0]?.text : '';
  const shops = it.shops
    .map((s) => ({ s, place: shopPlace(trip, s) }))
    .filter(({ s, place }) => !within.shopKey || within.shopKey !== (place?.id ?? 'name:' + (s.name || s.mapQuery).trim().toLowerCase()));
  // Areas the shops don't already show. A tip says where in words.
  const shown = new Set([within.areaId, ...it.shops.map((s) => shopPlace(trip, s)?.areaId)]);
  const areas = tip ? [] : it.areaIds.filter((a) => !shown.has(a));
  return (
    <li class={it.done ? 'done' : ''}>
      <label class="tick">
        <input type="checkbox" checked={it.done} aria-label={`${it.name}: bought`} onChange={(e) => onToggle(it.id, e.currentTarget.checked)} />
      </label>
      <div class="t">
        <b>{it.name}</b>
        {it.forIds.length > 0 && trip.travellers.length > 1 && (
          <span class="forwho">for {it.forIds.map((id) => trip.travellers.find((t) => t.id === id)?.name).filter(Boolean).join(', ')}</span>
        )}
        {shops.map(({ s, place }) => (
          <a key={s.id} class="at" href={shopLink(trip, s)} {...ext}>
            {within.shopKey && 'Also at '}{place?.name || s.name || s.mapQuery}
            {place?.areaId && place.areaId !== within.areaId && `, ${areaName(trip, place.areaId)}`}
          </a>
        ))}
        {tip && <small class="tip">{tip}</small>}
        {areas.length > 0 && <small>{within.areaId || it.shops.length ? 'Also: ' : ''}{areas.map((a) => areaName(trip, a)).join(', ')}</small>}
        {it.note && <small>{it.note}</small>}
        {!it.shops.length && !tip && !it.done && <button type="button" class="link addshop" aria-label={`Add a shop for ${it.name}`} onClick={onEdit}>Add a shop</button>}
      </div>
      <button type="button" class="roundbtn" aria-label={`Edit ${it.name}`} title="Edit" onClick={onEdit}>✎</button>
    </li>
  );
}
