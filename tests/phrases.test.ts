import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip, emptyPhrasebook } from '../src/model/validate';
import type { Trip } from '../src/model/schema';
import { STARTER, addStarter, stayTonight, translateUrl } from '../src/logic/phrases';
import { parseSources, tripToText } from '../src/logic/textCopy';
import { localToday } from '../src/model/util';

const trip = (): Trip => normalizeTrip(structuredClone(demo));

describe('phrasebook', () => {
  it('keeps emergency notes and defaults them for old files', () => {
    expect(trip().phrasebook.emergencyNotes).toMatch(/fictional/);
    const raw = structuredClone(demo) as any;
    delete raw.phrasebook.emergencyNotes;
    expect(normalizeTrip(raw).phrasebook.emergencyNotes).toBe('');
  });

  it('adds starter phrases without duplicating existing ones', () => {
    const t = trip();
    const before = t.phrasebook.groups.find((g) => g.name === 'Basics')!.phrases.length;
    const n = addStarter(t.phrasebook);
    const basics = t.phrasebook.groups.find((g) => g.name === 'Basics')!;
    // Hello, Please, Excuse me and Do you speak English? already exist in the demo.
    expect(basics.phrases.filter((p) => p.en === 'Hello')).toHaveLength(1);
    expect(basics.phrases.length).toBeGreaterThan(before);
    expect(addStarter(t.phrasebook)).toBe(0);
    expect(n).toBeGreaterThan(0);

    const fresh = emptyPhrasebook();
    expect(addStarter(fresh)).toBe(STARTER.reduce((s, g) => s + g.phrases.length, 0));
    expect(fresh.groups.map((g) => g.name)).toEqual(STARTER.map((g) => g.name));
  });

  it('links to Google Translate in the trip language', () => {
    expect(translateUrl('Thank you', 'pt-PT')).toContain('tl=pt&text=Thank%20you');
    expect(translateUrl('Thank you', 'zh-TW')).toContain('tl=zh-TW');
  });

  it('finds where the party is staying', () => {
    const s = stayTonight(trip());
    expect(s?.name).toBeTruthy();
  });

  it('shows tonight’s hotel on the day you change hotels', () => {
    const t = trip();
    // Out of the first hotel and into the second on the same day, today.
    const [d1, d2, d3] = t.days;
    d2.date = localToday();
    d2.stay = '';
    const old = { ...t.bookings.find((b) => b.kind === 'Hotel')!, id: 'h1', title: 'Old Hotel', dayIds: [d1.id, d2.id] };
    const next = { ...old, id: 'h2', title: 'New Hotel', dayIds: [d2.id, d3.id] };
    t.bookings = [old, next];
    expect(stayTonight(t)?.name).toBe('New Hotel');
    t.bookings = [next, old];
    expect(stayTonight(t)?.name).toBe('New Hotel');
    d2.stay = 'old hotel';
    expect(stayTonight(t)?.name).toBe('Old Hotel');
  });
});

describe('to confirm sources', () => {
  it('reads one link per line with an optional name', () => {
    expect(parseSources('CP (official) https://www.cp.pt/\nhttps://www.metrodoporto.pt/x\nno link here')).toEqual([
      { label: 'CP (official)', url: 'https://www.cp.pt/' },
      { label: 'metrodoporto.pt', url: 'https://www.metrodoporto.pt/x' },
    ]);
    expect(parseSources('bad javascript:alert(1)')).toEqual([]);
  });
});

describe('readable copy', () => {
  it('has the days, bookings, emergency and phrases', () => {
    const t = trip();
    const text = tripToText(t);
    expect(text).toContain(t.name);
    expect(text).toContain('DAY BY DAY');
    expect(text).toContain('Day 1 ·');
    expect(text).toContain(`Day ${t.days.length} ·`);
    expect(text).toContain('EMERGENCY');
    expect(text).toContain('112');
    expect(text).toContain('Obrigado / Obrigada');
    expect(text).toContain('Mosteiro dos Jerónimos');
    expect(text).toContain('STILL TO CONFIRM');
    expect(text).not.toContain('Metro runs to Porto Airport'); // already confirmed
  });
});
