import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip } from '../src/model/validate';
import { inviteLink, joinTrip, localTripId, parseInvite, randomCode, splitTrip } from '../src/sync/model';
import { parseHash } from '../src/router';

const trip = () => normalizeTrip(structuredClone(demo));

describe('splitting a trip into sections', () => {
  it('rebuilds the same trip under the other phone’s id', () => {
    const t = trip();
    const back = joinTrip('shared-abc', splitTrip(t));
    expect(back.id).toBe('shared-abc');
    const strip = (x: typeof t) => ({ ...x, id: '', createdAt: 0, updatedAt: 0 });
    expect(strip(back)).toEqual(strip(t));
  });

  it('puts every trip field somewhere, and never the local id or timestamps', () => {
    const secs = splitTrip(trip());
    const keys = Object.values(secs).flatMap((j) => Object.keys(JSON.parse(j)));
    expect(new Set(keys).size).toBe(keys.length); // no field in two sections
    expect(keys).not.toContain('id');
    expect(keys).not.toContain('updatedAt');
    expect(keys).toContain('days');
    expect(keys).toContain('name');
  });

  it('a change touches only its own section', () => {
    const t = trip();
    const before = splitTrip(t);
    t.expenses = [];
    const after = splitTrip(t);
    expect(Object.keys(after).filter((k) => after[k] !== before[k])).toEqual(['expenses']);
  });

  it('refuses sections that don’t make a valid trip', () => {
    expect(() => joinTrip('x', { core: '{"name": 5}' })).toThrow();
  });
});

describe('files that stay on each phone', () => {
  it('keeps everyone’s file references through a round trip', () => {
    const t = trip();
    t.bookings[0].attachmentIds = ['f-on-another-phone'];
    expect(joinTrip('x', splitTrip(t)).bookings[0].attachmentIds).toEqual(['f-on-another-phone']);
  });
});

describe('invite links', () => {
  it('makes long random codes from a clear alphabet', () => {
    const a = randomCode(24);
    expect(a).toMatch(/^[A-HJ-NP-Za-km-z2-9]{24}$/);
    expect(randomCode(24)).not.toBe(a);
  });

  it('round-trips through the link and the router', () => {
    const [s, c] = [randomCode(20), randomCode(24)];
    const link = inviteLink('https://example.github.io/app/#/trip/x/today', s, c);
    expect(link).toBe(`https://example.github.io/app/#/join/${s}/${c}`);
    expect(parseInvite(link)).toEqual({ shareId: s, code: c });
    expect(parseHash(new URL(link).hash)).toEqual({ name: 'join', shareId: s, code: c });
  });

  it('finds the link inside a pasted message', () => {
    const [s, c] = [randomCode(20), randomCode(24)];
    expect(parseInvite(`Join “Japan” in My Travel Companion: https://x.io/a/#/join/${s}/${c} see you!`)).toEqual({ shareId: s, code: c });
  });

  it('rejects things that aren’t invite links', () => {
    expect(parseInvite('https://example.com')).toBeNull();
    expect(parseInvite('#/join/short/x')).toBeNull();
    expect(parseInvite('#/join/<script>aaaaaaaaaaaa/bbbbbbbbbbbbbbbb')).toBeNull();
  });

  it('gives joined trips their own id', () => {
    expect(localTripId('abc')).toBe('shared-abc');
  });
});

describe('losing access to a shared trip', () => {
  it('a single refusal is treated as a hiccup, not removal', async () => {
    const { accessVerdict } = await import('../src/sync/model');
    expect(accessVerdict(['denied'])).toBe('wait');
    expect(accessVerdict(['denied', 'member'])).toBe('stay');
    expect(accessVerdict(['member'])).toBe('stay');
  });

  it('ends only after two refusals in a row', async () => {
    const { accessVerdict } = await import('../src/sync/model');
    expect(accessVerdict(['denied', 'denied'])).toBe('end');
    expect(accessVerdict(['denied', 'error'])).toBe('wait');
    expect(accessVerdict(['denied', 'error', 'denied'])).toBe('wait');
    expect(accessVerdict(['error', 'denied', 'denied'])).toBe('end');
  });
});
