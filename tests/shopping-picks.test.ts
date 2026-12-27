import { beforeEach, describe, expect, it } from 'vitest';
import type { Place, Trip } from '../src/model/schema';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip } from '../src/model/validate';
import { toPlaces } from '../src/logic/places';
import {
  SHOP_LIST, newShoppingItem, placeShop, pickedShop, placeEdited, saveItem, shopGroups, shopLink, shopLookups, syncShopping,
} from '../src/logic/shopping';

let t: Trip;
const mine = (over: Partial<Place> = {}): Place => ({
  id: 'mine', name: 'Corner shop', category: 'shop', areaId: 'alfama', url: 'https://maps.app.goo.gl/mine', lat: 38.7, lng: -9.13,
  note: 'Closed on Mondays', tags: 'gifts', list: 'Favourites', visited: true, areaGuessed: false, ...over,
});
const add = (name: string, shops: Trip['shopping']['items'][0]['shops'] = []) => {
  const it = newShoppingItem(t, name);
  it.shops = shops;
  t.shopping.items.push(it);
  return it;
};
const link = (id: string, name: string, n = 1) => ({ id, name, mapQuery: `https://maps.google.com/?q=38.71${n},-9.14`, placeId: '' });
const place = (id: string) => t.places.find((p) => p.id === id);

beforeEach(() => {
  t = normalizeTrip(structuredClone(demo));
  t.shopping.items = [];
});

describe('picking a shop already in Places', () => {
  it('links to it, takes its area, and never changes it', () => {
    t.places.push(mine());
    const it1 = add('Odd thing', [pickedShop(mine())]);
    syncShopping(t);
    syncShopping(t);
    expect(place('mine')).toEqual(mine());
    expect(it1.shops[0].placeId).toBe('mine');
    expect(it1.areaIds).toEqual(['alfama']);
    expect(shopLink(t, it1.shops[0])).toContain('maps.app.goo.gl/mine');
  });

  it('keeps no map link of its own, so an older app version leaves the place alone', () => {
    expect(pickedShop(mine())).toMatchObject({ name: 'Corner shop', mapQuery: '', placeId: 'mine' });
  });

  it('is not looked up on the map, even without a pin', () => {
    t.places.push(mine({ lat: null, lng: null }));
    add('Odd thing', [pickedShop(mine())]);
    syncShopping(t);
    expect(shopLookups(t)).toEqual([]);
  });

  it('stays in Places when the item goes, and the item keeps the name when the place goes', () => {
    t.places.push(mine());
    const it1 = add('Odd thing', [pickedShop(mine())]);
    syncShopping(t);
    t.places = t.places.filter((p) => p.id !== 'mine');
    syncShopping(t);
    expect(it1.shops[0]).toMatchObject({ name: 'Corner shop', placeId: '' });
    t.places.push(mine());
    it1.shops = [pickedShop(mine())];
    t.shopping.items = [];
    syncShopping(t);
    expect(place('mine')).toEqual(mine());
  });

  it('survives export and import', () => {
    t.places.push(mine());
    add('Odd thing', [pickedShop(mine())]);
    const back = normalizeTrip(JSON.parse(JSON.stringify(t)));
    expect(back.shopping.items[0].shops[0]).toMatchObject({ mapQuery: '', placeId: 'mine' });
  });

  it('a link never rewrites a place that is not from the shopping list', () => {
    t.places.push(mine());
    add('Odd thing', [{ ...link('s', 'Other name'), placeId: 'mine' }]);
    syncShopping(t);
    expect(place('mine')).toEqual(mine());
  });
});

describe('two items at one shop added from the shopping list', () => {
  let a: ReturnType<typeof add>, b: ReturnType<typeof add>, pid: string;
  beforeEach(() => {
    a = add('Mug', [link('s1', 'Gift shop')]);
    syncShopping(t);
    pid = a.shops[0].placeId;
    b = add('Plate', [pickedShop(place(pid)!)]);
    syncShopping(t);
  });

  it('share one place', () => {
    expect(b.shops[0].placeId).toBe(pid);
    expect(t.places.filter((p) => p.list === SHOP_LIST)).toHaveLength(1);
    expect(place(pid)!.note).toBe('For: Mug, Plate');
  });

  it('the shop stays while one of them uses it', () => {
    t.shopping.items = [b];
    syncShopping(t);
    expect(place(pid)).toMatchObject({ name: 'Gift shop', lat: 38.711 });
    t.shopping.items = [];
    syncShopping(t);
    expect(place(pid)).toBeUndefined();
  });

  it('a new link on one leaves the other where it was', () => {
    saveItem(t, a.id, { ...a, shops: [{ ...a.shops[0], mapQuery: link('x', '', 9).mapQuery }] });
    expect(place(pid)).toMatchObject({ lat: 38.711 });
    expect(a.shops[0].placeId).not.toBe(pid);
    expect(place(a.shops[0].placeId)).toMatchObject({ lat: 38.719 });
  });

  it('a new name goes to both', () => {
    saveItem(t, a.id, { ...a, shops: [{ ...a.shops[0], name: 'Gifts and more' }] });
    expect(place(pid)!.name).toBe('Gifts and more');
    expect(b.shops[0].name).toBe('Gifts and more');
  });

  it('a change made in Places is kept', () => {
    const p = place(pid)!;
    Object.assign(p, { name: 'New name', url: 'https://maps.app.goo.gl/new', lat: 38.72, lng: -9.15 });
    placeEdited(t, pid);
    syncShopping(t);
    expect(place(pid)).toMatchObject({ name: 'New name', url: 'https://maps.app.goo.gl/new', lat: 38.72 });
    expect(a.shops[0].name).toBe('New name');
  });
});

describe('saving an item', () => {
  it('puts a pin added by hand on the shop', () => {
    const it1 = add('Mug');
    saveItem(t, it1.id, { ...it1, shops: [{ id: 's', name: 'Tiny shop', mapQuery: 'https://maps.app.goo.gl/abc', placeId: '' }] }, { s: { lat: 38.7, lng: -9.1 } });
    expect(place(it1.shops[0].placeId)).toMatchObject({ name: 'Tiny shop', lat: 38.7, lng: -9.1 });
    expect(shopLookups(t)).toEqual([]);
  });

  it('puts the item back if it was removed on another phone meanwhile', () => {
    const it1 = add('Mug');
    t.shopping.items = [];
    saveItem(t, it1.id, { ...it1, name: 'Big mug' });
    expect(t.shopping.items.map((i) => i.name)).toEqual(['Big mug']);
  });
});

describe('when phones disagree', () => {
  it('a renamed shop keeps its new name when another item still has the old one', () => {
    const a = add('Mug', [link('s1', 'Gift shop')]);
    syncShopping(t);
    const p = place(a.shops[0].placeId)!;
    p.name = 'New name';
    const b = add('Plate', [pickedShop({ ...p, name: 'Gift shop' })]);
    syncShopping(t);
    expect(p.name).toBe('New name');
    expect([a.shops[0].name, b.shops[0].name]).toEqual(['New name', 'New name']);
  });

  it('a form left open keeps what others changed meanwhile', () => {
    const a = add('Mug', [link('s1', 'Gift shop')]);
    syncShopping(t);
    const opened = structuredClone(a);
    const p = place(a.shops[0].placeId)!;
    // Another phone corrects the shop in Places, and adds a second one.
    Object.assign(p, { name: 'Right name', url: 'https://maps.app.goo.gl/right', lat: 38.72, lng: -9.15 });
    placeEdited(t, p.id);
    a.shops.push({ id: 's2', name: 'Market', mapQuery: '', placeId: '' });
    saveItem(t, a.id, { ...opened, note: 'Blue' }, {}, opened);
    expect(a.note).toBe('Blue');
    expect(a.shops.map((s) => s.name)).toEqual(['Right name', 'Market']);
    expect(place(p.id)).toMatchObject({ name: 'Right name', url: 'https://maps.app.goo.gl/right', lat: 38.72 });
    expect(t.places.filter((x) => x.list === SHOP_LIST)).toHaveLength(1);
  });

  it('a shop taken off in the form stays off', () => {
    const a = add('Mug', [link('s1', 'Gift shop')]);
    syncShopping(t);
    const opened = structuredClone(a);
    a.shops[0].name = 'Changed elsewhere';
    saveItem(t, a.id, { ...opened, shops: [] }, {}, opened);
    expect(a.shops).toEqual([]);
  });

  it('a saved shop unlinked by an older version is linked again by its name', () => {
    t.places.push(mine());
    const a = add('Mug', [{ ...pickedShop(mine()), placeId: '' }]);
    syncShopping(t);
    expect(a.shops[0].placeId).toBe('mine');
    expect(a.areaIds).toEqual(['alfama']);
    expect(place('mine')).toEqual(mine());
  });

  it('but not when two saved places have that name', () => {
    t.places.push(mine(), mine({ id: 'other' }));
    const a = add('Mug', [{ ...pickedShop(mine()), placeId: '' }]);
    syncShopping(t);
    expect(a.shops[0].placeId).toBe('');
  });

  it('a shop whose link is emptied in Places becomes the user’s own, so no version removes it', () => {
    const a = add('Mug', [link('s1', 'Gift shop')]);
    syncShopping(t);
    const p = place(a.shops[0].placeId)!;
    p.url = '';
    placeEdited(t, p.id);
    expect(p.list).not.toBe(SHOP_LIST);
    t.shopping.items = [];
    syncShopping(t);
    expect(place(p.id)).toMatchObject({ lat: 38.711 });
  });

  it('a lookup keeps an area picked by hand', () => {
    const a = add('Mug', [{ id: 's', name: 'Tiny shop', mapQuery: 'https://maps.app.goo.gl/abc', placeId: '' }]);
    syncShopping(t);
    const p = place(a.shops[0].placeId)!;
    Object.assign(p, { areaId: 'gaia', areaGuessed: false });
    placeShop(t, p.id, 38.711, -9.137);
    expect(p).toMatchObject({ areaId: 'gaia', lat: 38.711 });
  });

  it('an imported list called “Shopping list” is not taken for the app’s own', () => {
    const r = toPlaces(t, [{ name: 'Corner shop', url: '', lat: 38.7, lng: -9.1, note: '', tags: '', list: SHOP_LIST, address: '' }]);
    t.places.push(...r.places);
    add('Mug');
    syncShopping(t);
    expect(t.places.some((p) => p.name === 'Corner shop')).toBe(true);
  });
});

describe('grouping by shop', () => {
  it('lists an item under each of its shops, one group per saved place, and the rest apart', () => {
    t.places.push(mine());
    const a = add('Mug', [pickedShop(mine()), { id: 'x', name: 'Market', mapQuery: '', placeId: '' }]);
    const b = add('Plate', [{ ...pickedShop(mine()) }]);
    const c = add('Bowl', [{ id: 'y', name: ' market', mapQuery: '', placeId: '' }]);
    const d = add('Card');
    syncShopping(t);
    const g = shopGroups(t, [a, b, c, d]);
    expect(g.groups.map((x) => [x.name, x.items.map((i) => i.name)])).toEqual([['Corner shop', ['Mug', 'Plate']], ['Market', ['Mug', 'Bowl']]]);
    expect(g.loose.map((i) => i.name)).toEqual(['Card']);
  });
});
