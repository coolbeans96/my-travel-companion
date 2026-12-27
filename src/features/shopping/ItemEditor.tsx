import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Place, ShopRef, ShoppingItem, Trip } from '../../model/schema';
import type { PlaceKind } from '../../logic/placeKinds';
import { newId } from '../../model/util';
import { confirmDialog, toast } from '../../ui/dialogs';
import { MapLinkField } from '../../ui/MapLinkField';
import type { LatLng } from '../../ui/pins';
import { readMapText } from '../../logic/places';
import { areaName } from '../../logic/itinerary';
import { autoAreas, pickedShop, rulesFor, saveItem, shopPlace, shopUrl } from '../../logic/shopping';
import { PlaceBox } from '../itinerary/PlaceBox';
import { saveShopping } from './save';

/** Shops first: the rest of the saved places can sell things too. */
const SHOPS_FIRST: PlaceKind[] = ['shop', 'food', 'sight', 'stay', 'other'];

interface ShopDraft extends ShopRef {
  /** A pin added by hand here. */
  pin: LatLng | null;
  /** Its Google Maps box is showing. */
  open: boolean;
}

interface Props {
  trip: Trip;
  item: ShoppingItem;
  /** Not on the list yet. */
  isNew: boolean;
  /** A new item's name, as typed in the add box. */
  typedName: string;
  onDone: () => void;
  /** Hears whether the form holds anything not saved yet. */
  onDirty: (dirty: boolean) => void;
}

export function ItemEditor({ trip, item, isNew, typedName, onDone, onDirty }: Props) {
  const [name, setName] = useState(isNew ? typedName : item.name);
  const [note, setNote] = useState(item.note);
  const [shops, setShops] = useState<ShopDraft[]>(() => item.shops.map((s) => ({ ...s, pin: null, open: false })));
  /** Typed in the shop box and not picked from the list: a shop with just a name. */
  const [typed, setTyped] = useState('');
  /** Counts picks, so the box starts afresh after each. */
  const [picks, setPicks] = useState(0);
  const [forIds, setForIds] = useState(item.forIds);
  const [manual, setManual] = useState(item.areaManual);
  const [areas, setAreas] = useState<string[]>(item.areaIds);
  const [err, setErr] = useState('');
  const busy = useRef(false);
  /** The item as it was when the form opened: what others change meanwhile is kept. */
  const [opened] = useState(() => structuredClone(item));
  const pid = item.id;

  const now = JSON.stringify([name, note, shops.map(({ open: _, ...s }) => s).filter((s) => s.name || s.mapQuery), typed.trim(), forIds, manual, manual && areas]);
  const [atStart] = useState(now);
  // A name typed in the add box isn't saved yet either.
  useLayoutEffect(() => onDirty(now !== atStart || (isNew && !!name.trim())), [now]);
  const nameBox = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (isNew && !typedName) nameBox.current?.focus(); }, []);

  const setShop = (id: string, patch: Partial<ShopDraft>) => setShops((old) => old.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const drop = (id: string) => setShops((old) => old.filter((s) => s.id !== id));
  const addShop = (s: ShopDraft) => {
    setShops((old) => [...old, s]);
    setTyped('');
    setPicks((n) => n + 1);
  };
  const pick = (p: Place) => {
    if (shops.some((s) => s.placeId === p.id)) {
      setTyped('');
      setPicks((n) => n + 1);
      return toast(`${p.name} is already on this item`);
    }
    addShop({ ...pickedShop(p), pin: null, open: false });
  };
  // Fill in the shop's name from a pasted link or share text, unless it was typed by hand.
  const setLink = (s: ShopDraft, mapQuery: string) => {
    const byHand = !!s.name && s.name !== readMapText(s.mapQuery).name;
    const read = readMapText(mapQuery);
    // A pin added by hand belongs to the link it was added for.
    const pin = read.url === readMapText(s.mapQuery).url ? s.pin : null;
    setShop(s.id, { mapQuery, pin, name: byHand ? s.name : read.url ? read.name : '' });
  };

  const clean = (): ShopRef[] => {
    const out = shops
      .map((s) => {
        // The link was taken off: the shop is only a name now, the one it had if the box is empty.
        const off = s.open && !s.mapQuery.trim();
        const name = s.name.trim() || (off && item.shops.find((x) => x.id === s.id)?.name) || '';
        return { id: s.id, name, mapQuery: s.mapQuery, placeId: off ? '' : s.placeId };
      })
      .filter((s) => s.name.trim() || s.mapQuery.trim());
    const extra = typed.trim();
    return extra ? [...out, { id: newId('sh'), name: extra, mapQuery: '', placeId: '' }] : out;
  };

  const save = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Give the item a name.');
    if (busy.current) return;
    busy.current = true;
    try {
      const next: ShoppingItem = { ...item, name, note, forIds, shops: clean(), areaManual: manual, areaIds: areas };
      const pins = Object.fromEntries(shops.filter((s) => s.pin).map((s) => [s.id, s.pin!]));
      await saveShopping(trip.id, (t) => saveItem(t, item.id, next, pins, opened));
      const tip = isNew && !next.shops.length ? rulesFor(trip, next)[0]?.text : '';
      toast(!isNew ? 'Saved' : tip ? `Added. ${tip}` : 'Added');
      onDone();
    } finally {
      busy.current = false;
    }
  };
  const remove = async () => {
    const own = item.shops.some((s) => s.placeId && s.mapQuery);
    if (!(await confirmDialog('Delete this item?', <p>“{item.name}” will be removed from your shopping list{own ? '. Shops added with it leave Places too, unless something else on the list uses them' : ''}.</p>, 'Delete item', true))) return;
    await saveShopping(trip.id, (t) => { t.shopping.items = t.shopping.items.filter((x) => x.id !== item.id); });
    toast('Deleted');
    onDone();
  };

  const auto = autoAreas(trip, { name, shops });
  // A link not saved yet, or changed: its area isn't known until then.
  const later = shops.some((s) => {
    const p = shopPlace(trip, s);
    return !!s.mapQuery.trim() && (!p || !!s.pin || p.url !== shopUrl(s));
  });

  return (
    <form class="editor sh-form" onSubmit={save} noValidate aria-labelledby={`se-h-${pid}`}>
      <h2 class="sec" id={`se-h-${pid}`}>{isNew ? 'Add an item' : 'Edit item'}</h2>
      <div class="field">
        <label for={`se-n-${pid}`}>Item</label>
        <input id={`se-n-${pid}`} ref={nameBox} type="text" value={name} onInput={(e) => setName(e.currentTarget.value)} />
      </div>

      {shops.length > 0 && <span class="lbl" id={`se-s-${pid}`}>Shops</span>}
      {shops.length > 0 && (
        <ul class="sh-picked" aria-labelledby={`se-s-${pid}`}>
          {shops.map((s) => {
            const p = shopPlace(trip, s);
            const label = s.name || readMapText(s.mapQuery).name || 'New shop';
            return (
              <li key={s.id}>
                {!s.open ? (
                  <div class="sh-one">
                    <span class="nm">{p && <span aria-hidden="true">📍 </span>}{label}</span>
                    {s.mapQuery && <button type="button" class="link" aria-label={`Edit the link of ${label}`} onClick={() => setShop(s.id, { open: true })}>Edit link</button>}
                    <button type="button" class="iconbtn" aria-label={`Take off ${label}`} onClick={() => drop(s.id)}>✕</button>
                  </div>
                ) : (
                  <div class="sh-link">
                    <MapLinkField
                      id={`ss-q-${s.id}`}
                      value={s.mapQuery}
                      name={s.name}
                      pin={s.pin}
                      pinned={!!p && p.lat !== null && p.url === shopUrl(s)}
                      hint={s.mapQuery.trim() ? <>“{s.mapQuery.trim()}” will be looked up on the map.</> : 'The name is filled in from it when the share includes it.'}
                      onInput={(v) => setLink(s, v)}
                      onPin={(pin) => setShop(s.id, { pin })}
                    />
                    <div class="field">
                      <label for={`ss-n-${s.id}`}>Shop name</label>
                      <input id={`ss-n-${s.id}`} type="text" value={s.name} onInput={(e) => setShop(s.id, { name: e.currentTarget.value })} />
                    </div>
                    <button type="button" class="link" onClick={() => drop(s.id)}>{item.shops.some((x) => x.id === s.id) ? 'Take this shop off' : 'Pick a saved shop instead'}</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!shops.some((s) => s.open && !item.shops.some((x) => x.id === s.id)) && (
        <>
          <PlaceBox
            key={picks}
            trip={trip}
            areaIds={[]}
            id={`se-shop-${pid}`}
            label={shops.length ? 'Add another shop' : 'Shop'}
            placeholder={trip.places.length ? 'Type or pick a saved shop' : 'Type a shop’s name'}
            order={SHOPS_FIRST}
            value={typed}
            onType={setTyped}
            onPick={pick}
          />
          <button type="button" class="link sh-paste" onClick={() => addShop({ id: newId('sh'), name: typed.trim(), mapQuery: '', placeId: '', pin: null, open: true })}>
            Paste a Google Maps link instead
          </button>
        </>
      )}

      <div class="field sh-area">
        <span class="lbl" id={`se-a-${pid}`}>Area</span>
        {manual ? (
          <>
            <div class="chips" role="group" aria-labelledby={`se-a-${pid}`}>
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
            <button type="button" class="link" onClick={() => setManual(false)}>Work it out from the shop</button>
          </>
        ) : (
          <div class="sh-one">
            <span class="nm">{later ? 'Worked out after saving' : auto.length ? auto.map((a) => areaName(trip, a)).join(', ') : 'No area yet'}</span>
            {trip.areas.length > 0 && <button type="button" class="link" aria-label="Change the area" onClick={() => { setAreas(auto); setManual(true); }}>Change</button>}
          </div>
        )}
      </div>

      {trip.travellers.length > 1 && (
        <div class="field">
          <span class="lbl" id={`se-w-${pid}`}>Whose list</span>
          <div class="sh-people" role="group" aria-labelledby={`se-w-${pid}`}>
            <button type="button" class="chip" aria-pressed={!forIds.length} onClick={() => setForIds([])}>Everyone</button>
            {trip.travellers.map((p) => (
              <button key={p.id} type="button" class="chip" aria-pressed={forIds.includes(p.id)} onClick={() => setForIds([p.id])}>{p.name}</button>
            ))}
          </div>
        </div>
      )}
      <div class="field">
        <label for={`se-x-${pid}`}>Note</label>
        <input id={`se-x-${pid}`} type="text" value={note} placeholder="e.g. Gift boxes for family" onInput={(e) => setNote(e.currentTarget.value)} />
      </div>
      <div class="btnrow sticky-save">
        <p class="err" role="alert" style="flex-basis:100%;margin:0">{err}</p>
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        {!isNew && <button class="danger" type="button" style="margin-left:auto" onClick={remove}>Delete</button>}
      </div>
    </form>
  );
}
