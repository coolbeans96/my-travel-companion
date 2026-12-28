import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip } from '../src/model/validate';
import type { PackingItem, Trip } from '../src/model/schema';
import { merge3 } from '../src/sync/merge';
import {
  addCategory, categoriesOf, categoryEmoji, categoryLabel, categoryTones, countPacked, guessCategory, initials, nearItem, nameCategory,
  putCategoryBack, removeCategory, renameCategory, reorder, sameItem, setNeed, sortItems, typeEmoji,
} from '../src/logic/packing';

const trip = (): Trip => normalizeTrip(structuredClone(demo));
const item = (over: Partial<PackingItem>): PackingItem => ({ id: 'k', name: 'x', category: 'Other', travellerIds: ['ana', 'ben'], shared: false, packedBy: [], ...over });

describe('the packing table', () => {
  it('initials: one letter, two when they clash, then a number', () => {
    expect(initials(['Ana', 'Ben'])).toEqual(['A', 'B']);
    expect(initials(['Ana', 'Alexandra', 'Ben'])).toEqual(['An', 'Al', 'B']);
    expect(initials(['Anna', 'Andrew'])).toEqual(['A1', 'A2']);
    expect(initials(['  '])).toEqual(['?']);
  });

  it('spots repeats: capitals, plurals and amounts don’t matter', () => {
    expect(sameItem('Socks x5', 'sock')).toBe(true);
    expect(sameItem('Toothbrushes', 'toothbrush')).toBe(true);
    expect(sameItem('Hat', 'Sun hat')).toBe(false);
    expect(sameItem('5', '6')).toBe(false); // nothing left to compare
    expect(sameItem('5', '5')).toBe(true);
    expect(nearItem('Hat', 'Sun hat')).toBe(true);
    expect(nearItem('帽子', '帽子')).toBe(true);
  });

  it('guesses a category from ideas, then similar items, then the last one picked', () => {
    const t = trip();
    expect(guessCategory(t, 'sunscreen', '')).toBe('Toiletries and medicine');
    t.packing.items.push(item({ id: 'z', name: 'Swim shorts', category: 'Clothing' }));
    expect(guessCategory(t, 'shorts', '')).toBe('Clothing');
    expect(guessCategory(t, 'tent', 'Electronics')).toBe('Electronics');
    expect(guessCategory(t, 'tent', 'Gone')).toBe('Other');
    t.packing.categories = [];
    t.packing.items = [];
    expect(guessCategory(t, 'tent', '')).toBe('Other');
  });

  it('a category’s emoji is its own, or picked from its name', () => {
    expect([categoryEmoji('Clothing'), categoryLabel('Clothing')]).toEqual(['👕', 'Clothing']);
    expect([categoryEmoji('🧦 Clothing'), categoryLabel('🧦 Clothing')]).toEqual(['🧦', 'Clothing']);
    expect(categoryEmoji('Odds and ends')).toBe('🏷️');
    expect(categoryLabel('🧦')).toBe('🧦');
    expect(nameCategory('👕', 'Clothing')).toBe('Clothing'); // the usual one isn't stored
    expect(nameCategory('', 'Clothing')).toBe('Clothing');
    expect(nameCategory('🧦', 'Clothing')).toBe('🧦 Clothing');
    expect(nameCategory('🇵🇹', 'Lisbon')).toBe('🇵🇹 Lisbon');
    expect(nameCategory('abc', 'Clothing')).toBeNull();
    expect(nameCategory('🧦👕', 'Clothing')).toBeNull();
    // A new emoji typed before or after the old one takes its place.
    expect([typeEmoji('👕🧦', '👕'), typeEmoji('🧦👕', '👕'), typeEmoji('👕👕', '👕'), typeEmoji('🧦', '👕'), typeEmoji('', '👕'), typeEmoji('ab', '👕')]).toEqual(['🧦', '🧦', '👕', '🧦', '', 'ab']);
  });

  it('each category gets its own colour, whatever the order', () => {
    const cats = [...trip().packing.categories, 'Camping', 'Photos', 'Music', 'Gifts'];
    const tones = categoryTones(cats);
    expect(new Set(tones.values()).size).toBe(9);
    expect(Math.max(...tones.values())).toBe(8);
    const usual = cats.slice(0, 5);
    const moved = categoryTones([...cats].reverse());
    for (const c of usual) expect(moved.get(c)).toBe(tones.get(c));
    expect(categoryTones(['🧦 Clothing']).get('🧦 Clothing')).toBe(tones.get('Clothing'));
    expect(categoryTones([...cats, 'One more']).size).toBe(10); // more than there are colours
  });

  it('the same name with another emoji is the same category', () => {
    const t = trip();
    expect(renameCategory(t, 'Clothing', '🧦 Clothing')).toBe(true);
    expect(addCategory(t, 'clothing')).toBe('🧦 Clothing');
    expect(renameCategory(t, 'Other', 'Clothing')).toBe(false);
    expect(renameCategory(t, 'Other', '🎒 Other')).toBe(true);
    removeCategory(t, '🧦 Clothing');
    expect(t.packing.items.find((k) => k.id === 'k2')!.category).toBe('🎒 Other');
  });

  it('a removed category can be put back where it was', () => {
    const t = trip();
    t.packing.categories = t.packing.categories.filter((c) => c !== 'Other');
    t.packing.items = t.packing.items.filter((k) => k.category !== 'Other');
    const before = structuredClone(t.packing);
    const gone = removeCategory(t, 'Clothing');
    expect(t.packing.categories).toContain('Other');
    putCategoryBack(t, gone);
    expect(t.packing).toEqual(before);
    // Something else was put in Other meanwhile: it stays there.
    const again = removeCategory(t, 'Clothing');
    t.packing.items.push(item({ id: 'new' }));
    putCategoryBack(t, again);
    expect(t.packing.items.find((k) => k.id === 'new')!.category).toBe('Other');
    expect(t.packing.categories).toContain('Other');
  });

  it('shows a category that only an item knows about', () => {
    const t = trip();
    t.packing.items.push(item({ id: 'z', category: 'Lost one' }));
    expect(categoriesOf(t).at(-1)).toBe('Lost one');
    expect(sortItems(t, t.packing.items, 'cat').at(-1)!.id).toBe('z');
  });

  it('sorts by category, name, or what one person still has to pack', () => {
    const t = trip();
    const ids = (s: string) => sortItems(t, t.packing.items, s).map((k) => k.id);
    t.packing.items.reverse();
    expect(ids('cat')).toEqual(['k1', 'k2', 'k3', 'k4']);
    expect(ids('item')).toEqual(['k2', 'k1', 'k3', 'k4']);
    expect(ids('p:ana')).toEqual(['k2', 'k3', 'k1', 'k4']); // k1 packed, k4 not Ana's
  });

  it('moves only what’s shown and leaves the rest where it was', () => {
    const l = ['a', 'b', 'c', 'd', 'e'];
    expect(reorder(l, ['d', 'b'], (x) => x)).toEqual(['a', 'd', 'c', 'b', 'e']);
    expect(reorder(l, ['gone', 'e', 'a'], (x) => x)).toEqual(['e', 'b', 'c', 'd', 'a']);
  });

  it('who needs it: at least one person, and ticks, sharing and bags follow', () => {
    const order = ['ana', 'ben'];
    const k = item({ packedBy: ['ana', 'ben'], bagIds: { ana: 'x', ben: 'y' } });
    const one = setNeed(k, order, 'ben', false)!;
    expect(one).toMatchObject({ travellerIds: ['ana'], packedBy: ['ana'], bagIds: { ana: 'x' } });
    expect(setNeed(one, order, 'ana', false)).toBeNull();
    expect(setNeed({ ...one, travellerIds: ['ben'], packedBy: [] }, order, 'ana', true)!.travellerIds).toEqual(['ana', 'ben']);
    expect(setNeed(item({ shared: true, packedBy: ['ben'] }), order, 'ben', false)).toMatchObject({ shared: false, packedBy: [] });
  });

  it('counts for one person or everyone', () => {
    const l = [item({ packedBy: ['ana'] }), item({ shared: true, packedBy: ['ben'] })];
    expect(countPacked(l)).toEqual({ done: 2, total: 3 });
    expect(countPacked(l, 'ana')).toEqual({ done: 2, total: 2 });
  });

  it('a move on one phone and a tick on another are both kept', () => {
    const base = trip().packing.items;
    const moved = reorder(base, ['k4', 'k1'], (k) => k.id);
    const ticked = base.map((k) => (k.id === 'k2' ? { ...k, packedBy: ['ben'] } : k));
    for (const out of [merge3(base, moved, ticked), merge3(base, ticked, moved)] as PackingItem[][]) {
      expect(out.map((k) => k.id)).toEqual(['k4', 'k2', 'k3', 'k1']);
      expect(out[1].packedBy).toEqual(['ben']);
    }
  });
});
