import type { Place, ShopRef, ShoppingItem, ShopRule, Trip } from '../model/schema';
import { newId, safeUrl } from '../model/util';
import { SHOP_LIST, matchArea, readMapText } from './places';
import { merge3 } from '../sync/merge';
import { mapUrl, placeUrl } from './itinerary';

/*
 * Shopping list rules.
 * - An item can have several shops. A shop with a Google Maps link or search
 *   gets a place in Places (category "shop", list "Shopping list"), kept in
 *   step when the shop changes and removed when no shop uses it any more.
 * - A shop picked from Places points at that place and never changes it. It
 *   holds a placeId and no mapQuery: older app versions rewrite the place of
 *   any shop that has a mapQuery.
 * - Unless picked by hand, an item's areas come from its shops' places and
 *   from the trip's shop rules (keywords like "port" → Gaia).
 */

export { SHOP_LIST };

/** Where tapping a shop goes: its link, else a Google Maps search. */
export function shopUrl(s: ShopRef): string {
  const m = readMapText(s.mapQuery);
  if (m.url) return safeUrl(m.url) || mapUrl(s.name || m.name);
  return mapUrl(s.mapQuery.trim() || s.name);
}

/** The place a shop points at, if it's still there. */
export const shopPlace = (t: Trip, s: ShopRef): Place | undefined => (s.placeId ? t.places.find((p) => p.id === s.placeId) : undefined);

/** Where tapping a shop on a list goes: a picked shop has its link in Places. */
export function shopLink(t: Trip, s: ShopRef): string {
  const p = s.mapQuery.trim() ? undefined : shopPlace(t, s);
  return p ? safeUrl(placeUrl(t, p)) || mapUrl(p.name) : shopUrl(s);
}

/** A shop for an item, picked from Places. One made by the shopping list keeps its link, so the items share it. */
export const pickedShop = (p: Place): ShopRef => ({ id: newId('sh'), name: p.name, mapQuery: p.list === SHOP_LIST ? p.url : '', placeId: p.id });

/**
 * What to look up on the map for a shop whose link holds no location:
 * the name in the link or share text, else the shop's name.
 */
export function shopSearch(s: ShopRef): string {
  const m = readMapText(s.mapQuery);
  if (m.coords) return '';
  return (m.name || s.name).trim();
}

export function rulesFor(trip: Trip, item: Pick<ShoppingItem, 'name' | 'shops'>): ShopRule[] {
  const text = [item.name, ...item.shops.map((s) => s.name)].join(' ').toLowerCase();
  return trip.shopping.rules.filter((r) => r.keywords.some((k) => k.trim() && text.includes(k.trim().toLowerCase())));
}

/** Areas worked out from shop places and rules, in the trip's area order. */
export function autoAreas(trip: Trip, item: Pick<ShoppingItem, 'name' | 'shops'>): string[] {
  const ids = new Set<string>();
  for (const s of item.shops) {
    const p = s.placeId ? trip.places.find((x) => x.id === s.placeId) : undefined;
    if (p?.areaId) ids.add(p.areaId);
  }
  for (const r of rulesFor(trip, item)) r.areaIds.forEach((a) => ids.add(a));
  return trip.areas.map((a) => a.id).filter((a) => ids.has(a));
}

function placeFor(t: Trip, s: ShopRef, item: ShoppingItem): Place {
  let p = shopPlace(t, s);
  // Saved by the user, not made here: never changed.
  if (p && p.list !== SHOP_LIST) return p;
  const url = shopUrl(s);
  // A new link here, while another item still uses the shop as it was: this one gets its own place.
  const was = p;
  if (was && was.url !== url && t.shopping.items.some((i) => i.shops.some((o) => o !== s && o.placeId === was.id && shopUrl(o) === was.url))) p = undefined;
  if (!p) {
    p = {
      id: newId('p'), name: '', category: 'shop', areaId: '', url: '', lat: null, lng: null,
      note: '', tags: '', list: SHOP_LIST, visited: false, areaGuessed: false,
    };
    t.places.push(p);
    s.placeId = p.id;
  }
  // Nothing new about the link: the place knows the name, so an item with an old copy can't undo a rename.
  if (p.url === url && p.name && s.name.trim()) {
    s.name = p.name;
    return p;
  }
  const mt = readMapText(s.mapQuery);
  const name = (s.name.trim() || mt.name || item.name).slice(0, 120);
  if (p.url !== url) {
    // A new link or search: forget the old location.
    const c = mt.coords;
    p.lat = c?.lat ?? null;
    p.lng = c?.lng ?? null;
    p.url = url;
    const m = matchArea(t.areas, { name, address: s.mapQuery, lat: p.lat, lng: p.lng });
    p.areaId = m.areaId;
    p.areaGuessed = m.guessed;
  }
  p.name = name;
  return p;
}

/** The one place saved by the user under this name. */
function onlyNamed(t: Trip, name: string): Place | undefined {
  const n = name.trim().toLowerCase();
  const same = n ? t.places.filter((p) => p.list !== SHOP_LIST && p.name.trim().toLowerCase() === n) : [];
  return same.length === 1 ? same[0] : undefined;
}

/** Remove shopping-made places no shop points at any more. */
export function pruneShopPlaces(t: Trip) {
  const used = new Set(t.shopping.items.flatMap((i) => i.shops.map((s) => s.placeId)).filter(Boolean));
  t.places = t.places.filter((p) => p.list !== SHOP_LIST || used.has(p.id));
}

/**
 * After an item is added or edited: make or update places for its shops,
 * tidy places nobody uses, note which items each place is for, and work out
 * the item's areas unless they were picked by hand.
 */
export function syncShopping(t: Trip) {
  for (const item of t.shopping.items) {
    for (const s of item.shops) {
      if (s.mapQuery.trim()) {
        placeFor(t, s, item);
        continue;
      }
      // Older app versions take the link to a picked shop off: found again by its exact name.
      const p = shopPlace(t, s) ?? onlyNamed(t, s.name);
      s.placeId = p?.id ?? '';
      if (p) s.name = p.name;
    }
  }
  pruneShopPlaces(t);
  for (const p of t.places) {
    if (p.list !== SHOP_LIST) continue;
    const forItems = t.shopping.items.filter((i) => i.shops.some((s) => s.placeId === p.id)).map((i) => i.name);
    p.note = forItems.length ? `For: ${forItems.join(', ')}` : '';
  }
  refreshAreas(t);
}

/** Shop places that still need a map lookup, with what to search for. */
export function shopLookups(t: Trip): { placeId: string; q: string; address: string }[] {
  const out: { placeId: string; q: string; address: string }[] = [];
  for (const item of t.shopping.items)
    for (const s of item.shops) {
      const p = shopPlace(t, s);
      const q = shopSearch(s);
      if (p && p.list === SHOP_LIST && s.mapQuery.trim() && p.lat === null && q && !out.some((o) => o.placeId === p.id))
        out.push({ placeId: p.id, q, address: readMapText(s.mapQuery).address });
    }
  return out;
}

/** Put a found location on a shop place and refresh areas. */
export function placeShop(t: Trip, placeId: string, lat: number, lng: number) {
  const p = t.places.find((x) => x.id === placeId);
  if (!p) return;
  // An area picked by hand while it had no pin stays.
  const byHand = p.lat === null && !!p.areaId && !p.areaGuessed;
  p.lat = lat;
  p.lng = lng;
  const m = matchArea(t.areas, { name: p.name, address: '', lat, lng });
  if (m.areaId && !byHand) {
    p.areaId = m.areaId;
    p.areaGuessed = m.guessed;
  }
  refreshAreas(t);
}

function refreshAreas(t: Trip) {
  for (const item of t.shopping.items) if (!item.areaManual) item.areaIds = autoAreas(t, item);
}

/** After a place is edited in Places: shops using it follow, so the shopping list doesn't undo the edit. */
export function placeEdited(t: Trip, placeId: string) {
  const p = t.places.find((x) => x.id === placeId);
  if (!p) return;
  // No link any more: it's the user's own now. Older app versions would remove one that no shop links to.
  if (p.list === SHOP_LIST && !p.url) p.list = 'Added here';
  for (const s of t.shopping.items.flatMap((i) => i.shops)) {
    if (s.placeId !== placeId) continue;
    s.name = p.name;
    if (s.mapQuery.trim() && shopUrl(s) !== p.url) s.mapQuery = p.url;
  }
  refreshAreas(t);
}

/**
 * Save an item's form. `pins`: positions added by hand, by shop id. `opened`: the
 * item when the form opened, so only what was changed in the form is applied.
 * An item removed on another phone meanwhile is put back.
 */
export function saveItem(t: Trip, id: string, form: ShoppingItem, pins: Record<string, { lat: number; lng: number }> = {}, opened?: ShoppingItem) {
  let it = t.shopping.items.find((x) => x.id === id);
  if (!it) {
    it = { ...form, id };
    t.shopping.items.push(it);
  }
  const was = opened ?? structuredClone(it);
  const mine: ShoppingItem = {
    ...form,
    name: form.name.trim().slice(0, 120),
    note: form.note.trim().slice(0, 300),
    shops: form.shops
      .map((s) => ({ ...s, name: s.name.trim().slice(0, 120), mapQuery: s.mapQuery.trim() }))
      .filter((s) => s.name || s.mapQuery),
  };
  // Renamed here: the shop's place has the new name, for every item using it.
  for (const s of mine.shops) {
    const o = was.shops.find((x) => x.id === s.id);
    const p = shopPlace(t, s);
    if (o && p && s.name && s.name !== o.name && s.mapQuery && p.list === SHOP_LIST && p.url === shopUrl(s)) p.name = s.name;
  }
  const next = merge3(was, mine, it) as ShoppingItem;
  // A shop taken off in the form stays off, even if it was changed elsewhere meanwhile.
  const off = new Set(was.shops.map((s) => s.id).filter((x) => !mine.shops.some((s) => s.id === x)));
  it.name = next.name;
  it.note = next.note;
  it.forIds = next.forIds;
  it.shops = next.shops.filter((s) => !off.has(s.id)).map((s) => ({ ...s }));
  it.areaManual = next.areaManual;
  if (it.areaManual) it.areaIds = form.areaManual ? form.areaIds : next.areaIds;
  syncShopping(t);
  for (const s of it.shops) {
    const pin = pins[s.id];
    if (pin && shopPlace(t, s)?.list === SHOP_LIST) placeShop(t, s.placeId, pin.lat, pin.lng);
  }
}

export interface ShopGroup {
  key: string;
  name: string;
  place?: Place;
  shop: ShopRef;
  items: ShoppingItem[];
}

/** Items by shop, in the trip's area order. An item sold in several shops is under each; `loose` have none. */
export function shopGroups(t: Trip, items: ShoppingItem[]): { groups: ShopGroup[]; loose: ShoppingItem[] } {
  const by = new Map<string, ShopGroup>();
  for (const item of items)
    for (const s of item.shops) {
      const place = shopPlace(t, s);
      const name = (place?.name || s.name || s.mapQuery).trim();
      const key = place?.id ?? 'name:' + name.toLowerCase();
      const g = by.get(key) ?? { key, name, place, shop: s, items: [] };
      if (!g.items.includes(item)) g.items.push(item);
      by.set(key, g);
    }
  const order = (g: ShopGroup) => {
    const i = t.areas.findIndex((a) => a.id === g.place?.areaId);
    return i < 0 ? t.areas.length : i;
  };
  return {
    groups: [...by.values()].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name)),
    loose: items.filter((i) => !i.shops.length),
  };
}

export function newShoppingItem(trip: Trip, name: string, forIds: string[] = []): ShoppingItem {
  const item: ShoppingItem = { id: newId('i'), name: name.trim().slice(0, 120), shops: [], note: '', forIds, areaIds: [], areaManual: false, done: false };
  item.areaIds = autoAreas(trip, item);
  return item;
}
