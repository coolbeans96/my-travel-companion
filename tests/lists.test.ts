import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip } from '../src/model/validate';
import type { PackingItem, Trip } from '../src/model/schema';
import { SHOP_LIST, autoAreas, newShoppingItem, placeShop, rulesFor, shopLookups, shopUrl, syncShopping } from '../src/logic/shopping';
import { readMapText } from '../src/logic/places';
import { allowanceFor, checkBags, parseAllowance, roomLeft } from '../src/logic/luggage';
import { addCategory, fullyPacked, isPacked, newPackingItem, packProgress, removeCategory, renameCategory, setPacked, sharedPacker, splitNames, bagContents, bagName, bagOf, setBag, tidyBags } from '../src/logic/packing';

const trip = (): Trip => normalizeTrip(structuredClone(demo));

describe('shopping', () => {
  it('reads old files with one shop as text', () => {
    const raw = structuredClone(demo) as any;
    raw.shopping.items[0].shop = 'Conserveira de Lisboa';
    const t = normalizeTrip(raw);
    expect(t.shopping.items[0].shops).toMatchObject([{ name: 'Conserveira de Lisboa', mapQuery: '', placeId: '' }]);
    expect(t.shopping.items[1].shops).toEqual([]);
  });

  it('works out areas from rules', () => {
    const t = trip();
    const item = newShoppingItem(t, 'Cork wallet');
    expect(item.areaIds).toEqual(['baixa']);
    expect(rulesFor(t, item)[0].text).toMatch(/Cork shops/);
    expect(newShoppingItem(t, 'Something odd').areaIds).toEqual([]);
  });

  it('a shop with a map link becomes a place, with its area from the coordinates', () => {
    const t = trip();
    const item = newShoppingItem(t, 'Gloves');
    item.shops = [
      { id: 's1', name: 'Luvaria Ulisses', mapQuery: 'https://www.google.com/maps/place/Luvaria/@38.7111,-9.1404,17z', placeId: '' },
      { id: 's2', name: 'Any glove shop', mapQuery: '', placeId: '' },
    ];
    t.shopping.items.push(item);
    const before = t.places.length;
    syncShopping(t);
    expect(t.places.length).toBe(before + 1);
    const p = t.places.find((x) => x.id === item.shops[0].placeId)!;
    expect(p).toMatchObject({ name: 'Luvaria Ulisses', category: 'shop', list: SHOP_LIST, lat: 38.7111, lng: -9.1404, note: 'For: Gloves' });
    expect(p.areaId).toBe('baixa');
    expect(item.shops[1].placeId).toBe('');
    expect(item.areaIds).toEqual(['baixa']);
    expect(shopLookups(t)).toEqual([]);
  });

  it('a search becomes a place to look up; the found spot sets the area', () => {
    const t = trip();
    const item = newShoppingItem(t, 'Port glasses');
    item.shops = [{ id: 's1', name: 'Gaia shop', mapQuery: 'Vinologia Porto', placeId: '' }];
    t.shopping.items.push(item);
    syncShopping(t);
    expect(shopUrl(item.shops[0])).toContain('query=Vinologia%20Porto');
    const look = shopLookups(t);
    expect(look).toEqual([{ placeId: item.shops[0].placeId, q: 'Vinologia Porto', address: '' }]);
    placeShop(t, look[0].placeId, 41.1381, -8.6131);
    expect(t.places.find((x) => x.id === look[0].placeId)?.lat).toBe(41.1381);
    expect(shopLookups(t)).toEqual([]);
  });

  it('removing the shop or the item removes its place; hand-picked areas stay', () => {
    const t = trip();
    const item = newShoppingItem(t, 'Tea');
    item.shops = [{ id: 's1', name: 'Tea shop', mapQuery: 'https://maps.google.com/?q=38.71,-9.14', placeId: '' }];
    t.shopping.items.push(item);
    syncShopping(t);
    const pid = item.shops[0].placeId;
    expect(t.places.some((p) => p.id === pid)).toBe(true);
    item.areaManual = true;
    item.areaIds = ['gaia'];
    item.shops = [];
    syncShopping(t);
    expect(t.places.some((p) => p.id === pid)).toBe(false);
    expect(item.areaIds).toEqual(['gaia']);
    expect(autoAreas(t, item)).toEqual([]);
  });

  it('reads Google Maps share text and links without a location', () => {
    const share = readMapText('The Fantastic World of the Portuguese Sardine\nhttps://maps.app.goo.gl/AbC123xyz');
    expect(share).toMatchObject({ url: 'https://maps.app.goo.gl/AbC123xyz', name: 'The Fantastic World of the Portuguese Sardine', coords: null, short: true });
    expect(readMapText('https://maps.app.goo.gl/AbC123xyz')).toMatchObject({ name: '', short: true });
    const noCoords = readMapText('https://www.google.com/maps/place/The+Fantastic+World+of+the+Portuguese+Sardine/data=!4m2!3m1!1s0xd19:0x1?entry=ttu');
    expect(noCoords).toMatchObject({ name: 'The Fantastic World of the Portuguese Sardine', coords: null, short: false });
    expect(readMapText('https://www.google.com/maps/place/Sardines/@38.7105,-9.1372,17z').coords).toEqual({ lat: 38.7105, lng: -9.1372 });
    expect(readMapText('https://maps.google.com/?q=Conserveira+de+Lisboa').name).toBe('Conserveira de Lisboa');
    expect(readMapText('Conserveira de Lisboa')).toMatchObject({ url: '', name: 'Conserveira de Lisboa', address: '' });
    // Android share text: name, address, link on separate lines.
    expect(readMapText('Conserveira de Lisboa\nR. dos Bacalhoeiros 34, 1100-071 Lisboa, Portugal\nhttps://maps.app.goo.gl/q1')).toMatchObject({
      name: 'Conserveira de Lisboa',
      address: 'R. dos Bacalhoeiros 34, 1100-071 Lisboa, Portugal',
      short: true,
    });
  });

  it('looks up a shop by the name in its link, or by the shop name for a short link', () => {
    const t = trip();
    const item = newShoppingItem(t, 'Sardines');
    item.shops = [
      { id: 's1', name: '', mapQuery: 'https://www.google.com/maps/place/The+Fantastic+World+of+the+Portuguese+Sardine/data=!4m2', placeId: '' },
      { id: 's2', name: 'Conserveira de Lisboa', mapQuery: 'https://maps.app.goo.gl/xyz', placeId: '' },
    ];
    t.shopping.items.push(item);
    syncShopping(t);
    expect(shopLookups(t).map((l) => l.q)).toEqual(['The Fantastic World of the Portuguese Sardine', 'Conserveira de Lisboa']);
    expect(t.places.find((p) => p.id === item.shops[0].placeId)?.name).toBe('The Fantastic World of the Portuguese Sardine');
    expect(shopUrl(item.shops[1])).toBe('https://maps.app.goo.gl/xyz');
  });

  it('keeps places from imports untouched', () => {
    const t = trip();
    const n = t.places.length;
    syncShopping(t);
    expect(t.places.length).toBe(n);
  });
});

describe('luggage', () => {
  it('reads allowances from ticket wording', () => {
    expect(parseAllowance('Baggage: 1 x 23kg checked bag each. Cabin: 1 piece up to 8 kg.')).toEqual([
      { kind: 'checked', pieces: 1, kg: 23 },
      { kind: 'cabin', pieces: 1, kg: 8 },
    ]);
    expect(parseAllowance('Checked baggage 2PC\nHand baggage 7kg')).toEqual([
      { kind: 'checked', pieces: 2, kg: null },
      { kind: 'cabin', pieces: 1, kg: 7 },
    ]);
    expect(parseAllowance('Free baggage allowance: 30 kg')).toEqual([{ kind: 'checked', pieces: 0, kg: 30 }]);
    // E-ticket table: the value sits under a heading on another line.
    expect(parseAllowance('FLIGHT CLASS DATE BAGGAGE\nBI 097 Y 12MAY 30K')).toEqual([{ kind: 'checked', pieces: 0, kg: 30 }]);
    expect(parseAllowance('Hold luggage: 2 × 23 kg\nPersonal item (under seat): 1 bag, 4 kg')).toEqual([
      { kind: 'checked', pieces: 2, kg: 23 },
      { kind: 'personal', pieces: 1, kg: 4 },
    ]);
    expect(parseAllowance('Allowance: 1 x 20kg checked, 1 x 7kg cabin')).toEqual([
      { kind: 'checked', pieces: 1, kg: 20 },
      { kind: 'cabin', pieces: 1, kg: 7 },
    ]);
    expect(parseAllowance('Departs 09:40, terminal 1. Seat 14A.')).toEqual([]);
  });

  it('flags bags over the allowance', () => {
    const t = trip();
    t.packing.allowances = [
      { id: 'a1', travellerId: '', kind: 'checked', pieces: 1, kg: 23, bookingId: '' },
      { id: 'a2', travellerId: 'ben', kind: 'cabin', pieces: 0, kg: 10, bookingId: '' },
    ];
    const x = { photoId: '', tracker: false };
    t.packing.bags = [
      { id: 'b1', name: 'Big case', travellerId: 'ana', kind: 'checked', weightKg: 24.5, ...x },
      { id: 'b2', name: '', travellerId: 'ana', kind: 'checked', weightKg: 10, ...x },
      { id: 'b3', name: '', travellerId: 'ben', kind: 'cabin', weightKg: 6, ...x },
      { id: 'b4', name: '', travellerId: 'ben', kind: 'cabin', weightKg: 5, ...x },
    ];
    const ana = checkBags(t, 'ana');
    expect(ana[0].problems).toEqual(['2 bags, but only 1 allowed', 'Big case is 1.5 kg over 23 kg']);
    expect(roomLeft(t, t.packing.bags[1])).toBe(13);
    const ben = checkBags(t, 'ben');
    expect(ben.map((c) => c.kind)).toEqual(['checked', 'cabin']);
    expect(ben[1].problems).toEqual(['1 kg over the 10 kg total']);
    expect(roomLeft(t, t.packing.bags[3])).toBe(-1);
    expect(allowanceFor(t, 'ana', 'cabin')).toBeNull();
  });

  it('keeps only valid bags and allowances from files', () => {
    const raw = structuredClone(demo) as any;
    raw.packing.bags = [{ id: 'x', travellerId: 'nobody', kind: 'checked', weightKg: 5 }, { id: 'y', travellerId: 'ana', kind: 'odd', weightKg: '12.345', tracker: true, photoId: 'f1' }];
    raw.packing.allowances = [{ travellerId: 'zed', kind: 'cabin', pieces: 1, kg: 7, bookingId: 'b-out' }];
    raw.shopping.items[0].forIds = ['ana', 'zed'];
    const t = normalizeTrip(raw);
    expect(t.packing.bags).toEqual([{ id: 'y', name: '', travellerId: 'ana', kind: 'checked', weightKg: 12.3, photoId: 'f1', tracker: true }]);
    expect(t.packing.allowances[0]).toMatchObject({ travellerId: '', kind: 'cabin', pieces: 1, kg: 7, bookingId: 'b-out' });
    expect(t.shopping.items[0].forIds).toEqual(['ana']);
    expect(t.shopping.items[1].forIds).toEqual([]);
  });
});

describe('packing', () => {
  const item = (over: Partial<PackingItem>): PackingItem => ({ id: 'k', name: 'x', category: 'Other', travellerIds: ['ana', 'ben'], shared: false, packedBy: [], ...over });

  it('own items: each person packs theirs; shared: once is enough', () => {
    let k = item({});
    k = setPacked(k, 'ana', true);
    expect(isPacked(k, 'ana')).toBe(true);
    expect(isPacked(k, 'ben')).toBe(false);
    expect(fullyPacked(k)).toBe(false);
    let s = item({ shared: true });
    s = setPacked(s, 'ben', true);
    expect(isPacked(s, 'ana')).toBe(true);
    expect(fullyPacked(s)).toBe(true);
    expect(setPacked(s, 'ben', false).packedBy).toEqual([]);
  });

  it('counts progress per person and for everyone', () => {
    const t = trip();
    t.packing.items = [
      item({ id: 'a', packedBy: ['ana'] }),
      item({ id: 'b', shared: true }),
      item({ id: 'c', travellerIds: ['ben'] }),
    ];
    expect(packProgress(t, 'ana')).toEqual({ done: 1, total: 2 });
    expect(packProgress(t, 'ben')).toEqual({ done: 0, total: 3 });
    expect(packProgress(t)).toEqual({ done: 1, total: 4 });
  });

  it('a shared item remembers who packed it for everyone', () => {
    expect(sharedPacker(item({ shared: true }))).toBe('');
    expect(sharedPacker(setPacked(item({ shared: true }), 'ben', true))).toBe('ben');
    expect(sharedPacker(item({ packedBy: ['ana'] }))).toBe('');
  });

  it('adds several items typed with commas', () => {
    expect(splitNames(' socks,  hat ,, Socks,wool   gloves ')).toEqual(['socks', 'hat', 'wool gloves']);
    expect(splitNames(' , ')).toEqual([]);
  });

  it('which bag: each person picks theirs; a shared item has one bag', () => {
    let k = item({});
    k = setBag(k, 'ana', 'bag1');
    k = setBag(k, 'ben', 'bag1');
    expect(k.bagIds).toEqual({ ana: 'bag1', ben: 'bag1' });
    expect(bagOf(k, 'ben')).toBe('bag1');
    k = setBag(k, 'ben', '');
    expect(k.bagIds).toEqual({ ana: 'bag1' });
    expect('bagIds' in setBag(k, 'ana', '')).toBe(false); // left out when empty
    // Made shared: keeps the first bag, for everyone.
    const s = tidyBags({ ...k, shared: true }, null);
    expect(s.bagIds).toEqual({ '': 'bag1' });
    expect(bagOf(s, 'ben')).toBe('bag1');
    // A removed bag is forgotten.
    expect('bagIds' in tidyBags(k, new Set(['other']))).toBe(false);
  });

  it('a bag lists what is in it, and whose', () => {
    const t = trip();
    t.packing.bags = [{ id: 'cab', name: '', travellerId: 'ana', kind: 'cabin', weightKg: null, photoId: '', tracker: false }];
    t.packing.items = [
      item({ id: 'j', name: 'Winter jackets', shared: true, packedBy: ['ana'], bagIds: { '': 'cab' } }),
      item({ id: 'b', name: 'Toothbrush', packedBy: ['ben'], bagIds: { ana: 'cab', ben: 'cab' } }),
    ];
    expect(bagName(t, t.packing.bags[0])).toBe('Ana’s cabin bag');
    expect(bagContents(t, t.packing.bags[0]).map((x) => `${x.name}: ${x.packed}`)).toEqual([
      'Winter jackets: true',
      'Toothbrush: false',
      'Toothbrush (Ben’s): true',
    ]);
  });

  it('checking a file keeps only real bags for people who need the item', () => {
    const raw = structuredClone(demo) as unknown as Trip;
    raw.packing.bags = [{ id: 'cab', name: '', travellerId: 'ana', kind: 'cabin', weightKg: null, photoId: '', tracker: false }];
    const [own, shared] = raw.packing.items;
    own.bagIds = { ana: 'cab', ben: 'gone', zed: 'cab', '': 'cab' };
    shared.shared = true;
    shared.bagIds = { '': 'cab', ana: 'cab' };
    const t = normalizeTrip(raw);
    expect(t.packing.items[0].bagIds).toEqual({ ana: 'cab' });
    expect(t.packing.items[1].bagIds).toEqual({ '': 'cab' });
    expect('bagIds' in t.packing.items[2]).toBe(false);
  });

  it('new items are for everyone unless someone is named', () => {
    const t = trip();
    expect(newPackingItem(t, ' Camera ', 'Electronics').travellerIds).toEqual(['ana', 'ben']);
    expect(newPackingItem(t, 'Camera', 'Electronics', ['ben']).travellerIds).toEqual(['ben']);
  });

  it('adds, renames and removes your own categories', () => {
    const t = trip();
    expect(addCategory(t, '  Baby   things ')).toBe('Baby things');
    expect(addCategory(t, 'baby things')).toBe('Baby things');
    t.packing.items.push(newPackingItem(t, 'Nappies', 'Baby things'));
    expect(renameCategory(t, 'Baby things', 'Clothing')).toBe(false);
    expect(renameCategory(t, 'Baby things', 'For the baby')).toBe(true);
    expect(t.packing.items.at(-1)!.category).toBe('For the baby');
    removeCategory(t, 'For the baby');
    expect(t.packing.categories).not.toContain('For the baby');
    expect(t.packing.items.at(-1)!.category).toBe('Other');
  });
});
