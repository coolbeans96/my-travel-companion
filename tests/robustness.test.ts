import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { TripFileError, normalizeTrip } from '../src/model/validate';
import { tripToText } from '../src/logic/textCopy';
import { dayViews } from '../src/logic/dayswap';

// Trips arrive as files from other people: a damaged or hand-edited file must
// either import cleanly or be refused with a readable message, never crash.
const JUNK: unknown[] = [null, 0, -1, 1e12, '', 'x', true, [], [null], [1, 'a'], {}, { id: 5 }, [{}], [{ id: {} }], NaN];

function tryNormalize(raw: unknown) {
  try {
    return normalizeTrip(raw);
  } catch (e) {
    expect(e, String(e)).toBeInstanceOf(TripFileError);
    return null;
  }
}

describe('damaged trip files', () => {
  it('survives junk in every top-level field', () => {
    for (const key of Object.keys(demo)) {
      for (const j of JUNK) {
        const raw = structuredClone(demo) as any;
        raw[key] = j;
        const t = tryNormalize(raw);
        if (t) {
          // The result must be usable by the screens that walk the whole trip.
          expect(() => tripToText(t), `${key}=${JSON.stringify(j)}`).not.toThrow();
          expect(() => dayViews(t)).not.toThrow();
        }
      }
    }
  });

  it('survives junk one level down', () => {
    for (const key of ['days', 'bookings', 'places', 'expenses', 'toConfirm']) {
      const list = (demo as any)[key] as any[];
      for (const field of Object.keys(list[0])) {
        for (const j of JUNK) {
          const raw = structuredClone(demo) as any;
          raw[key][0][field] = j;
          const t = tryNormalize(raw);
          if (t) expect(() => tripToText(t), `${key}[0].${field}=${JSON.stringify(j)}`).not.toThrow();
        }
      }
    }
    for (const key of ['shopping', 'packing', 'phrasebook']) {
      for (const field of Object.keys((demo as any)[key])) {
        for (const j of JUNK) {
          const raw = structuredClone(demo) as any;
          raw[key][field] = j;
          const t = tryNormalize(raw);
          if (t) expect(() => tripToText(t), `${key}.${field}=${JSON.stringify(j)}`).not.toThrow();
        }
      }
    }
  });

  it('refuses non-trips with a message', () => {
    for (const j of [null, 1, 'trip', [], {}]) expect(() => normalizeTrip(j)).toThrow(TripFileError);
  });
});
