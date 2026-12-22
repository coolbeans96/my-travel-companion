import { useState } from 'preact/hooks';
import type { ShopRef, ShoppingItem, Trip } from '../../model/schema';
import { newId } from '../../model/util';
import { updateTrip } from '../../db/trips';
import { confirmDialog, toast } from '../../ui/dialogs';
import { findPlace } from '../../ui/findPlace';
import { LinkPinNote, linkWithoutPin, offerPins } from '../../ui/pins';
import { daysForArea, readMapText } from '../../logic/places';
import { areaName } from '../../logic/itinerary';
import { newShoppingItem, placeShop, rulesFor, shopLookups, shopUrl, syncShopping } from '../../logic/shopping';
import { tripHref } from '../../router';

const ext = { target: '_blank', rel: 'noopener' } as const;

/** Save a change to the list, keep Places in step, then find new shops on the map in the background. */
export async function saveShopping(tripId: string, fn: (t: Trip) => void) {
  const t = await updateTrip(tripId, (d) => {
    fn(d);
    syncShopping(d);
  });
  const todo = shopLookups(t);
  if (!todo.length || !navigator.onLine) return;
  let found = 0;
  const missed: string[] = [];
  for (const { placeId, q, address } of todo) {
    try {
      const hit = await findPlace(t, q, address);
      if (!hit) { missed.push(q); continue; }
      await updateTrip(tripId, (d) => placeShop(d, placeId, hit.lat, hit.lng));
      found++;
    } catch {
      missed.push(q);
    }
  }
  // Offer to pin the shops not found, once per shop in this session (saving again shouldn't nag).
  const ask = todo.filter((x) => missed.includes(x.q) && !askedShops.has(x.placeId));
  for (const x of ask) askedShops.add(x.placeId);
  if (ask.length) {
    if (found) toast(found === 1 ? 'Shop added to Places, on the map' : `${found} shops added to Places, on the map`);
    const added = await offerPins(ask.map((x) => ({ name: x.q, save: async (c) => { await updateTrip(tripId, (d) => placeShop(d, x.placeId, c.lat, c.lng)); } })));
    if (added) toast(added === 1 ? 'Pin added' : `${added} pins added`);
  } else if (missed.length) toast(`${missed.join(', ')} isn’t on the map yet: add the pin in Places.`);
  else if (found) toast(found === 1 ? 'Shop added to Places, on the map' : `${found} shops added to Places, on the map`);
}

/** Shops already offered a pin this session. */
const askedShops = new Set<string>();

type View = 'area' | 'all';

export function Shopping({ trip }: { trip: Trip }) {
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [view, setView] = useState<View>(() => (localStorage.getItem('tc.shopview2') as View) || 'all');
  const people = trip.travellers;
  const [who, setWho] = useState<string>(() => {
    const s = localStorage.getItem('tc.shopwho.' + trip.id) ?? '';
    return people.some((p) => p.id === s) ? s : '';
  });
  const pickWho = (id: string) => {
    setWho(id);
    try { localStorage.setItem('tc.shopwho.' + trip.id, id); } catch { /* fine */ }
  };
  // A person's view shows their own items and everyone's.
  const items = trip.shopping.items.filter((i) => !who || !i.forIds.length || i.forIds.includes(who));
  const open = items.filter((i) => !i.done);
  const bought = items.filter((i) => i.done);
  const have = new Set(items.map((i) => i.name.toLowerCase()));
  const ideas = trip.shopping.ideas.filter((x) => !have.has(x.name.toLowerCase()));

  const pick = (v: View) => {
    setView(v);
    try { localStorage.setItem('tc.shopview2', v); } catch { /* not saved: fine */ }
  };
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

  const row = (it: ShoppingItem, inArea?: string) =>
    editing === it.id ? (
      <li key={(inArea ?? '') + it.id} class="sh-editing"><ItemEditor trip={trip} item={it} onDone={() => setEditing(null)} /></li>
    ) : (
      <ItemRow key={(inArea ?? '') + it.id} trip={trip} it={it} inArea={inArea} onToggle={toggle} onEdit={() => setEditing(it.id)} />
    );

  // Group open items by area, in trip order; items with no area at the end.
  const groups = trip.areas
    .map((a) => ({ a, list: open.filter((i) => i.areaIds.includes(a.id)) }))
    .filter((g) => g.list.length);
  const loose = open.filter((i) => !i.areaIds.some((a) => trip.areas.some((x) => x.id === a)));

  return (
    <section aria-labelledby="sh-h">
      <div class="dayhead">
        <div>
          <h2 class="sec" id="sh-h" style="margin:0">Shopping</h2>
          <p class="bsub">{open.length} to buy{bought.length ? ` · ${bought.length} bought` : ''}. Items show on the days you’re near them.</p>
        </div>
      </div>

      {people.length > 1 && (
        <div class="seg sh-who" role="group" aria-label="Whose list">
          <button type="button" aria-pressed={who === ''} onClick={() => pickWho('')}>Everyone</button>
          {people.map((p) => (
            <button key={p.id} type="button" aria-pressed={who === p.id} onClick={() => pickWho(p.id)}>{p.name}</button>
          ))}
        </div>
      )}
      <form class="addrow sh-add" onSubmit={(e) => { e.preventDefault(); void add(text); setText(''); }}>
        <input
          type="text"
          value={text}
          placeholder={who ? `Add to ${people.find((p) => p.id === who)?.name}’s list` : 'Add something to buy'}
          aria-label="Something to buy"
          onInput={(e) => setText(e.currentTarget.value)}
        />
        <button class="primary" type="submit">Add</button>
      </form>
      {ideas.length > 0 && (
        <div class="sh-ideas" aria-label="Ideas">
          <span>Ideas:</span>
          {ideas.map((x) => <button key={x.name} type="button" class="btn" onClick={() => add(x.name)}>+ {x.name}</button>)}
        </div>
      )}

      {open.length > 0 && (
        <div class="seg" role="group" aria-label="Show">
          <button type="button" aria-pressed={view === 'all'} onClick={() => pick('all')}>List</button>
          <button type="button" aria-pressed={view === 'area'} onClick={() => pick('area')}>By area</button>
        </div>
      )}

      {!items.length && <p class="placeholder">Nothing on your list yet. Add gifts, snacks and things to pick up, with the shops that sell them.</p>}

      {view === 'all' ? (
        open.length > 0 && <ul class="shlist">{open.map((i) => row(i))}</ul>
      ) : (
        <>
          {groups.map(({ a, list }) => {
            const days = daysForArea(trip, a.id);
            return (
              <div class="sh-group" key={a.id}>
                <h3>
                  {a.name}
                  {days.length > 0 && <span class="days">Day {days.join(', ')}</span>}
                </h3>
                {a.shopHint && <p class="hint">{a.shopHint}</p>}
                <ul class="shlist">{list.map((i) => row(i, a.id))}</ul>
              </div>
            );
          })}
          {loose.length > 0 && (
            <div class="sh-group">
              <h3>No area yet</h3>
              <p class="hint">Add a shop with a map link, or pick an area with ✎, to see these on the right days.</p>
              <ul class="shlist">{loose.map((i) => row(i))}</ul>
            </div>
          )}
        </>
      )}

      {bought.length > 0 && (
        <details class="sh-bought">
          <summary>Bought ({bought.length})</summary>
          <ul class="shlist">{bought.map((i) => row(i))}</ul>
        </details>
      )}
    </section>
  );
}

function ItemRow({ trip, it, inArea, onToggle, onEdit }: { trip: Trip; it: ShoppingItem; inArea?: string; onToggle: (id: string, d: boolean) => void; onEdit: () => void }) {
  const tip = !it.shops.length ? rulesFor(trip, it)[0]?.text : '';
  const otherAreas = it.areaIds.filter((a) => a !== inArea);
  return (
    <li class={it.done ? 'done' : ''}>
      <label class="tick">
        <input type="checkbox" checked={it.done} aria-label={`${it.name}: bought`} onChange={(e) => onToggle(it.id, e.currentTarget.checked)} />
      </label>
      <div class="t">
        <b>{it.name}</b>
        {it.forIds.length > 0 && trip.travellers.length > 1 && (
          <span class="forwho">{it.forIds.map((id) => trip.travellers.find((t) => t.id === id)?.name).filter(Boolean).join(', ')}</span>
        )}
        {it.shops.length > 0 && (
          <div class="shops">
            {it.shops.map((s) => (
              <a key={s.id} class="shopchip" href={shopUrl(s)} {...ext}>
                🛍️ {s.name || s.mapQuery}
                {s.placeId && <span class="pin" title="In Places" aria-label="(in Places)">📍</span>}
              </a>
            ))}
          </div>
        )}
        {it.note && <small>{it.note}</small>}
        {tip && <small class="tip">💡 {tip}</small>}
        {otherAreas.length > 0 && (
          <small class="areas">{inArea ? 'Also: ' : ''}{otherAreas.map((a) => areaName(trip, a)).join(' · ')}</small>
        )}
      </div>
      <button type="button" class="btn iconish" aria-label={`Edit ${it.name}`} onClick={onEdit}>✎</button>
    </li>
  );
}

/** Says what will happen with what was pasted. */
export function MapHint({ text, shopName }: { text: string; shopName: string }) {
  if (!text.trim()) return <>Add a link or search to put this shop in Places and on the map.</>;
  const m = readMapText(text);
  if (m.coords) return <>📍 Location read from the link. It will be added to Places.</>;
  const q = (m.name || shopName).trim();
  if (m.address) return <>📍 It will be added to Places, found by its address: {m.address}.</>;
  if (q) return <>📍 It will be added to Places, and “{q}” looked up on the map.</>;
  return <>This link alone doesn’t say which shop it is. Type the shop’s name below so it can be found on the map.</>;
}

interface ShopDraft { id: string; name: string; mapQuery: string; placeId: string }

function ItemEditor({ trip, item, onDone }: { trip: Trip; item: ShoppingItem; onDone: () => void }) {
  const [name, setName] = useState(item.name);
  const [note, setNote] = useState(item.note);
  const [shops, setShops] = useState<ShopDraft[]>(() => item.shops.map((s) => ({ ...s })));
  const [forId, setForId] = useState(item.forIds[0] ?? '');
  const [manual, setManual] = useState(item.areaManual);
  const [areas, setAreas] = useState<string[]>(item.areaIds);
  const [err, setErr] = useState('');
  const pid = item.id;

  const setShop = (i: number, patch: Partial<ShopDraft>) => setShops((old) => old.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  // Fill in the shop's name from a pasted link or share text, unless it was typed by hand.
  const setShopLink = (i: number, mapQuery: string) =>
    setShops((old) => old.map((s, k) => {
      if (k !== i) return s;
      const typedByHand = !!s.name && s.name !== readMapText(s.mapQuery).name;
      const now = readMapText(mapQuery);
      return { ...s, mapQuery, name: typedByHand ? s.name : now.url ? now.name : '' };
    }));
  const save = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Give the item a name.');
    const clean: ShopRef[] = shops
      .map((s) => ({ ...s, name: s.name.trim().slice(0, 120), mapQuery: s.mapQuery.trim() }))
      .filter((s) => s.name || s.mapQuery);
    await saveShopping(trip.id, (t) => {
      const it = t.shopping.items.find((x) => x.id === item.id);
      if (!it) return;
      it.name = name.trim().slice(0, 120);
      it.note = note.trim().slice(0, 300);
      it.forIds = forId ? [forId] : [];
      it.shops = clean;
      it.areaManual = manual;
      if (manual) it.areaIds = areas;
    });
    toast('Saved');
    onDone();
  };
  const remove = async () => {
    if (!(await confirmDialog('Remove this item?', <p>“{item.name}” will be removed from your shopping list{item.shops.some((s) => s.placeId) ? ', and its shops from Places if nothing else uses them' : ''}.</p>, 'Remove', true))) return;
    await saveShopping(trip.id, (t) => { t.shopping.items = t.shopping.items.filter((x) => x.id !== item.id); });
    toast('Removed');
    onDone();
  };

  return (
    <form class="editor sh-edit" onSubmit={save} noValidate aria-label={`Edit ${item.name}`}>
      <div class="field">
        <label for={`se-n-${pid}`}>Item</label>
        <input id={`se-n-${pid}`} type="text" value={name} onInput={(e) => setName(e.currentTarget.value)} />
      </div>
      {trip.travellers.length > 1 && (
        <div class="field">
          <span class="lbl" id={`se-w-${pid}`}>Whose list</span>
          <div class="seg" role="group" aria-labelledby={`se-w-${pid}`}>
            <button type="button" aria-pressed={forId === ''} onClick={() => setForId('')}>Everyone</button>
            {trip.travellers.map((p) => (
              <button key={p.id} type="button" aria-pressed={forId === p.id} onClick={() => setForId(p.id)}>{p.name}</button>
            ))}
          </div>
        </div>
      )}
      <fieldset class="sh-shops">
        <legend>Where to buy it</legend>
        {shops.map((s, i) => (
          <div class="sh-shop" key={s.id}>
            <div class="field">
              <label for={`ss-q-${s.id}`}>Shop {shops.length > 1 ? i + 1 : ''}: Google Maps share or search</label>
              <textarea id={`ss-q-${s.id}`} rows={2} placeholder="In Google Maps tap Share, then paste here. Or type a search." value={s.mapQuery}
                onInput={(e) => setShopLink(i, e.currentTarget.value)} />
            </div>
            <div class="field">
              <label for={`ss-n-${s.id}`}>Shop name</label>
              <input id={`ss-n-${s.id}`} type="text" placeholder="Filled in from what you paste, if it says" value={s.name} onInput={(e) => setShop(i, { name: e.currentTarget.value })} />
              {linkWithoutPin(s.mapQuery) && !readMapText(s.mapQuery).address ? (
                <LinkPinNote text={s.mapQuery} />
              ) : (
                <p class="hint"><MapHint text={s.mapQuery} shopName={s.name} /></p>
              )}
            </div>
            <button type="button" class="link danger-link" onClick={() => setShops(shops.filter((_, k) => k !== i))}>Remove this shop</button>
          </div>
        ))}
        <button type="button" class="ghost" onClick={() => setShops([...shops, { id: newId('sh'), name: '', mapQuery: '', placeId: '' }])}>
          + Add {shops.length ? 'another shop' : 'a shop'}
        </button>
      </fieldset>
      <div class="field">
        <label for={`se-x-${pid}`}>Note</label>
        <input id={`se-x-${pid}`} type="text" value={note} placeholder="e.g. Gift boxes for family" onInput={(e) => setNote(e.currentTarget.value)} />
      </div>
      <fieldset>
        <legend>Areas</legend>
        <label class="inline">
          <input type="checkbox" checked={!manual} onChange={(e) => setManual(!e.currentTarget.checked)} /> Work it out from the shops
        </label>
        {manual && (
          <div class="chips" role="group" aria-label="Areas">
            {trip.areas.map((a) => (
              <button
                key={a.id}
                type="button"
                class="chip"
                aria-pressed={areas.includes(a.id)}
                onClick={() => setAreas(areas.includes(a.id) ? areas.filter((x) => x !== a.id) : [...areas, a.id])}
              >
                {a.name}
              </button>
            ))}
          </div>
        )}
        {!manual && <p class="hint">Now: {item.areaIds.length ? item.areaIds.map((a) => areaName(trip, a)).join(', ') : 'no area yet'}. Updated after saving.</p>}
      </fieldset>
      <p class="err" role="alert">{err}</p>
      <div class="btnrow">
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        <button class="danger" type="button" style="margin-left:auto" onClick={remove}>Remove</button>
      </div>
      {item.shops.some((s) => s.placeId) && <p class="hint">Shops with a map link are in <a href={tripHref(trip.id, 'places')}>Places</a>.</p>}
    </form>
  );
}
