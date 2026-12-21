import type { Place, ShopRef, ShoppingItem, ShopRule, Trip } from '../model/schema';
import { newId, safeUrl } from '../model/util';
import { matchArea, readMapText } from './places';
import { mapUrl } from './itinerary';

/*
 * Shopping list rules.
 * - An item can have several shops. A shop with a Google Maps link or search
 *   gets a place in Places (category "shop", list "Shopping list"), kept in
 *   step when the shop changes and removed when no shop uses it any more.
 * - Unless picked by hand, an item's areas come from its shops' places and
 *   from the trip's shop rules (keywords like "port" → Gaia).
 */

export const SHOP_LIST = 'Shopping list';

/** Where tapping a shop goes: its link, else a Google Maps search. */
export function shopUrl(s: ShopRef): string {
  const m = readMapText(s.mapQuery);
  if (m.url) return safeUrl(m.url) || mapUrl(s.name || m.name);
  return mapUrl(s.mapQuery.trim() || s.name);
}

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
  let p = s.placeId ? t.places.find((x) => x.id === s.placeId) : undefined;
  if (!p) {
    p = {
      id: newId('p'), name: '', category: 'shop', areaId: '', url: '', lat: null, lng: null,
      note: '', tags: '', list: SHOP_LIST, visited: false, areaGuessed: false,
    };
    t.places.push(p);
    s.placeId = p.id;
  }
  const url = shopUrl(s);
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
      if (s.mapQuery.trim()) placeFor(t, s, item);
      else s.placeId = '';
    }
  }
  pruneShopPlaces(t);
  for (const p of t.places) {
    if (p.list !== SHOP_LIST) continue;
    const forItems = t.shopping.items.filter((i) => i.shops.some((s) => s.placeId === p.id)).map((i) => i.name);
    p.note = forItems.length ? `For: ${forItems.join(', ')}` : '';
  }
  for (const item of t.shopping.items) if (!item.areaManual) item.areaIds = autoAreas(t, item);
}

/** Shop places that still need a map lookup, with what to search for. */
export function shopLookups(t: Trip): { placeId: string; q: string; address: string }[] {
  const out: { placeId: string; q: string; address: string }[] = [];
  for (const item of t.shopping.items)
    for (const s of item.shops) {
      const p = s.placeId ? t.places.find((x) => x.id === s.placeId) : undefined;
      const q = shopSearch(s);
      if (p && p.lat === null && q && !out.some((o) => o.placeId === p.id))
        out.push({ placeId: p.id, q, address: readMapText(s.mapQuery).address });
    }
  return out;
}

/** Put a found location on a shop place and refresh areas. */
export function placeShop(t: Trip, placeId: string, lat: number, lng: number) {
  const p = t.places.find((x) => x.id === placeId);
  if (!p) return;
  p.lat = lat;
  p.lng = lng;
  const m = matchArea(t.areas, { name: p.name, address: '', lat, lng });
  if (m.areaId) {
    p.areaId = m.areaId;
    p.areaGuessed = m.guessed;
  }
  for (const item of t.shopping.items) if (!item.areaManual) item.areaIds = autoAreas(t, item);
}

export function newShoppingItem(trip: Trip, name: string, forIds: string[] = []): ShoppingItem {
  const item: ShoppingItem = { id: newId('i'), name: name.trim().slice(0, 120), shops: [], note: '', forIds, areaIds: [], areaManual: false, done: false };
  item.areaIds = autoAreas(trip, item);
  return item;
}
