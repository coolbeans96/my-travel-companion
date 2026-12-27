import { describe, expect, it } from 'vitest';
import type { Phrasebook } from '../src/model/schema';
import { dropGroup, dropPhrase, dropTaxi, nameGroup, putEmergency, putPhrase, putTaxi, type EmergencyRow } from '../src/logic/phraseEdit';
import { findPhrases } from '../src/logic/phrases';

const p = (en: string, local = '', roman = '') => ({ en, local, roman });
const book = (): Phrasebook => ({
  language: 'pt-PT',
  languageName: 'Portuguese',
  groups: [
    { name: 'Basics', phrases: [p('Hello', 'Olá', 'oh-LAH'), p('Please', 'Por favor'), p('Thank you')] },
    { name: 'Food', phrases: [p('The bill, please', 'A conta, por favor'), p('Water, please')] },
    { name: 'Shopping', phrases: [p('How much is it?', 'Quanto custa?')] },
  ],
  taxiCards: [
    { name: 'Hotel', local: 'Hotel', address: 'Rua A' },
    { name: 'Station', local: 'Estação', address: '' },
    { name: 'Museum', local: 'Museu', address: '' },
  ],
  emergency: [{ label: 'Emergency', number: '112' }, { label: 'Clinic', number: '200' }],
  emergencyNotes: 'Allergic to nuts',
});
/** Before: as the form opened. Now: after someone else's change. */
const pair = (change: (b: Phrasebook) => void = () => {}) => {
  const now = book();
  change(now);
  return { before: book(), now };
};
const names = (b: Phrasebook, g: number) => b.groups[g].phrases.map((x) => x.en);

describe('saving a phrase', () => {
  it('changes the right phrase after an earlier one was removed', () => {
    const { before, now } = pair((b) => { b.groups[0].phrases.splice(0, 1); });
    putPhrase(now, before, { gi: 0, pi: 1 }, p('Please', 'Se faz favor'), 0);
    expect(now.groups[0].phrases).toEqual([p('Please', 'Se faz favor'), p('Thank you')]);
  });
  it('changes the right group after an earlier group was removed or renamed', () => {
    const a = pair((b) => { b.groups.splice(0, 1); });
    putPhrase(a.now, a.before, { gi: 1, pi: 1 }, p('Water, please', 'Água'), 1);
    expect(a.now.groups[0].phrases[1].local).toBe('Água');
    expect(a.now.groups[1].phrases).toHaveLength(1);
    const c = pair((b) => { b.groups[1].name = 'Eating'; });
    putPhrase(c.now, c.before, null, p('Tea'), 1);
    expect(names(c.now, 1)).toContain('Tea');
    expect(c.now.groups).toHaveLength(3);
  });
  it('keeps what someone else filled in on the same phrase', () => {
    const { before, now } = pair((b) => { b.groups[1].phrases[1].roman = 'AH-gwah'; });
    putPhrase(now, before, { gi: 1, pi: 1 }, p('Water, please', ' Água '), 1);
    expect(now.groups[1].phrases[1]).toEqual(p('Water, please', 'Água', 'AH-gwah'));
  });
  it('moves to another group, and stays put when only the words changed', () => {
    const a = pair();
    putPhrase(a.now, a.before, { gi: 0, pi: 1 }, p('Please', 'Por favor'), 1);
    expect(names(a.now, 0)).toEqual(['Hello', 'Thank you']);
    expect(names(a.now, 1)).toEqual(['The bill, please', 'Water, please', 'Please']);
    // Someone else moved it: it stays where they put it.
    const c = pair((b) => { b.groups[2].phrases.push(b.groups[0].phrases.splice(1, 1)[0]); });
    putPhrase(c.now, c.before, { gi: 0, pi: 1 }, p('Please', 'Se faz favor'), 0);
    expect(c.now.groups[2].phrases[1].local).toBe('Se faz favor');
    expect(names(c.now, 0)).toEqual(['Hello', 'Thank you']);
  });
  it('puts typing back if the phrase or its group was removed, but not an untouched one', () => {
    const a = pair((b) => { b.groups.splice(1, 1); });
    putPhrase(a.now, a.before, { gi: 1, pi: 1 }, p('Water, please', 'Água'), 1);
    expect(a.now.groups.find((g) => g.name === 'Food')!.phrases).toEqual([p('Water, please', 'Água')]);
    const c = pair((b) => { b.groups[0].phrases.splice(0, 1); });
    putPhrase(c.now, c.before, { gi: 0, pi: 0 }, p('Hello', 'Olá', 'oh-LAH'), 0);
    expect(names(c.now, 0)).toEqual(['Please', 'Thank you']);
  });
  it('is not fooled by the same words in another group', () => {
    const twice = (b: Phrasebook) => { b.groups[1].phrases.push(p('Hello', 'Olá', 'oh-LAH')); };
    const before = book(); twice(before);
    const now = book(); twice(now);
    now.groups[0].phrases.splice(0, 1);
    dropPhrase(now, before, { gi: 0, pi: 0 });
    expect(names(now, 1)).toContain('Hello');
  });
  it('removes only the phrase asked for', () => {
    const { before, now } = pair((b) => { b.groups[0].phrases.splice(0, 1); });
    dropPhrase(now, before, { gi: 0, pi: 1 });
    expect(names(now, 0)).toEqual(['Thank you']);
    dropPhrase(now, before, { gi: 0, pi: 1 });
    expect(names(now, 0)).toEqual(['Thank you']);
  });
});

describe('groups', () => {
  it('removes the group asked for, and keeps phrases added to it meanwhile', () => {
    const a = pair((b) => { b.groups.splice(0, 1); });
    dropGroup(a.now, a.before, 1);
    expect(a.now.groups.map((g) => g.name)).toEqual(['Shopping']);
    const c = pair((b) => { b.groups[1].phrases.push(p('Tea')); });
    dropGroup(c.now, c.before, 1);
    expect(c.now.groups[1]).toEqual({ name: 'Food', phrases: [p('Tea')] });
  });
  it('renames the right one, never to a name in use', () => {
    const { before, now } = pair((b) => { b.groups.splice(0, 1); });
    expect(nameGroup(now, before, 1, 'Eating')).toBe('done');
    expect(now.groups.map((g) => g.name)).toEqual(['Eating', 'Shopping']);
    expect(nameGroup(now, now, 0, 'shopping')).toBe('taken');
    expect(nameGroup(now, now, 0, 'EATING')).toBe('done');
  });
});

describe('taxi cards', () => {
  it('changes and removes the right card', () => {
    const { before, now } = pair((b) => { b.taxiCards.splice(0, 1); });
    putTaxi(now, before, 1, { name: 'Station', local: 'Estação Central', address: '' });
    expect(now.taxiCards.map((c) => c.local)).toEqual(['Estação Central', 'Museu']);
    dropTaxi(now, before, 2);
    expect(now.taxiCards.map((c) => c.name)).toEqual(['Station']);
    putTaxi(now, before, null, { name: ' Zoo ', local: '', address: '' });
    expect(now.taxiCards[1]).toEqual({ name: 'Zoo', local: '', address: '' });
  });
});

describe('the emergency card', () => {
  const rows = (b: Phrasebook): EmergencyRow[] => b.emergency.map((x, from) => ({ ...x, from }));
  it('keeps a number added elsewhere when only the notes changed', () => {
    const { before, now } = pair((b) => { b.emergency.push({ label: 'Hotline', number: '300' }); });
    putEmergency(now, before, rows(before), 'Allergic to nuts and eggs');
    expect(now.emergency).toHaveLength(3);
    expect(now.emergencyNotes).toBe('Allergic to nuts and eggs');
  });
  it('keeps notes and other rows changed elsewhere', () => {
    const { before, now } = pair((b) => { b.emergencyNotes = 'New'; b.emergency[0].number = '911'; });
    const mine = rows(before);
    mine[1].number = '201';
    putEmergency(now, before, [...mine, { label: '', number: '400' }, { label: '', number: '' }], before.emergencyNotes);
    expect(now.emergencyNotes).toBe('New');
    expect(now.emergency).toEqual([{ label: 'Emergency', number: '911' }, { label: 'Clinic', number: '201' }, { label: 'Emergency', number: '400' }]);
  });
  it('takes out only the row taken out', () => {
    const { before, now } = pair((b) => { b.emergency.splice(0, 1); b.emergency.push({ label: 'Hotline', number: '300' }); });
    putEmergency(now, before, rows(before).slice(0, 1), before.emergencyNotes);
    expect(now.emergency).toEqual([{ label: 'Hotline', number: '300' }]);
  });
});

describe('searching', () => {
  const found = (q: string) => { const r = findPhrases(book(), q); return [...r.phrases.map((x) => x.p.en), ...r.cards.map((x) => x.c.name)]; };
  it('looks in English, the local words, how to say it and taxi cards', () => {
    expect(found('bill')).toEqual(['The bill, please']);
    expect(found('OLA')).toEqual(['Hello']);
    expect(found('oh-lah')).toEqual(['Hello']);
    expect(found('estacao')).toEqual(['Station']);
    expect(found('please water')).toEqual(['Water, please']);
    expect(found('zzz')).toEqual([]);
  });
  it('finds Japanese, Thai and Arabic, and any apostrophe', () => {
    const b = book();
    b.groups[0].phrases = [p('I don’t understand', 'わかりません'), p('Thank you', 'ขอบคุณ'), p('Hello', 'مرحبا')];
    expect(findPhrases(b, "don't").phrases).toHaveLength(1);
    for (const q of ['わかり', 'ขอบ', 'مرح']) expect(findPhrases(b, q).phrases).toHaveLength(1);
  });
});

describe('when it can’t be found, or has a twin', () => {
  it('says so instead of claiming it was deleted', () => {
    const { before, now } = pair((b) => { b.groups[0].phrases[2].en = 'Thanks'; b.groups[1].phrases.push(p('Tea')); b.taxiCards.splice(0, 1); });
    expect(dropPhrase(now, before, { gi: 0, pi: 2 })).toBe(false);
    expect(dropPhrase(now, before, { gi: 0, pi: 0 })).toBe(true);
    expect(dropGroup(now, before, 1)).toBe(false);
    expect(dropGroup(now, before, 2)).toBe(true);
    expect(dropTaxi(now, before, 0)).toBe(false);
    expect(dropTaxi(now, before, 1)).toBe(true);
  });
  it('says so when the group to rename is gone', () => {
    const { before, now } = pair((b) => { b.groups.splice(1, 1); });
    expect(nameGroup(now, before, 1, 'Eating')).toBe('gone');
  });
  it('deletes the twin asked for, not the one someone filled in', () => {
    const twins = () => { const b = book(); b.groups[0].phrases = [p('Thank you'), p('Thank you')]; return b; };
    const now = twins();
    now.groups[0].phrases[0].local = 'Obrigado';
    dropPhrase(now, twins(), { gi: 0, pi: 1 });
    expect(now.groups[0].phrases).toEqual([p('Thank you', 'Obrigado')]);
  });
});
