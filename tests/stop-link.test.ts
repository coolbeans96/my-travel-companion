import { describe, expect, it } from 'vitest';
import { geoAfterLink, nameFromShare, tidyMapText } from '../src/logic/stopLink';

const SHARE = 'Belém Tower\nAv. Brasília, 1400-038 Lisboa\nhttps://maps.app.goo.gl/abc123';
const auto = { lat: 38.7, lng: -9.1, query: 'Lunch', manual: false };
const hand = { ...auto, manual: true };

describe('a Google Maps share pasted into a stop', () => {
  it('fills in an empty name, and follows a second paste', () => {
    expect(nameFromShare('', '', SHARE)).toBe('Belém Tower');
    expect(nameFromShare('Belém Tower', 'Belém Tower', 'Pena Palace\nhttps://maps.app.goo.gl/x')).toBe('Pena Palace');
  });
  it('never replaces a typed name', () => {
    expect(nameFromShare('Lunch', '', SHARE)).toBe('');
    expect(nameFromShare('Lunch', 'Belém Tower', SHARE)).toBe('');
  });
  it('leaves the name alone when the text has no link or no name', () => {
    expect(nameFromShare('', '', 'Belém Tower')).toBe('');
    expect(nameFromShare('', '', 'https://maps.app.goo.gl/abc123')).toBe('');
  });
  it('saves only the link, so every app version can open it', () => {
    expect(tidyMapText(SHARE)).toBe('https://maps.app.goo.gl/abc123');
    expect(tidyMapText(' Chiado,\n Lisbon ')).toBe('Chiado, Lisbon');
    expect(tidyMapText('38.71, -9.13')).toBe('38.71, -9.13');
  });
  it('drops the old place’s pin for a different link', () => {
    const base = { mapQuery: 'https://maps.app.goo.gl/old', geo: hand };
    expect(geoAfterLink(base, SHARE)).toBeNull();
    expect(geoAfterLink(base, base.mapQuery)).toBe(hand);
    expect(geoAfterLink(base, '')).toBe(hand);
    expect(geoAfterLink(base, base.mapQuery + '?g_st=ac')).toBe(hand);
  });
  it('taking off a link that held the position takes its pin off', () => {
    const at = 'https://www.google.com/maps/place/X/@38.5,-9.5,17z';
    expect(geoAfterLink({ mapQuery: at, geo: hand }, '')).toBeNull();
    expect(geoAfterLink({ mapQuery: at, geo: hand }, at)).toBe(hand);
  });
  it('a first link keeps a pin added by hand, and one found by name unless the share says more', () => {
    expect(geoAfterLink({ mapQuery: '', geo: hand }, SHARE)).toBe(hand);
    expect(geoAfterLink({ mapQuery: '', geo: auto }, 'https://maps.app.goo.gl/abc123')).toBe(auto);
    expect(geoAfterLink({ mapQuery: '', geo: auto }, SHARE)).toBeNull();
  });
});
