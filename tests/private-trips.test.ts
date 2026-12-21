// Checks any private trip files in reference/ (gitignored) still import.
// On GitHub there are none, so this does nothing there.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTripFile } from '../src/model/validate';

const dir = join(import.meta.dirname, '..', 'reference');
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.trip.json')) : [];

describe.skipIf(!files.length)('private trip files', () => {
  for (const f of files) {
    it(`${f} is a valid trip`, () => {
      const raw = JSON.parse(readFileSync(join(dir, f), 'utf8')).trip;
      const t = parseTripFile(readFileSync(join(dir, f), 'utf8'));
      // Nothing dropped by validation.
      expect(t.days.length).toBe(raw.days.length);
      expect(t.days.map((d) => d.stops.length)).toEqual(raw.days.map((d: { stops: unknown[] }) => d.stops.length));
      expect(t.days.map((d) => d.liveLinks.length)).toEqual(raw.days.map((d: { liveLinks: unknown[] }) => d.liveLinks.length));
      expect(t.days.map((d) => d.areaIds.length)).toEqual(raw.days.map((d: { areaIds: unknown[] }) => d.areaIds.length));
      expect(t.bookings.length).toBe(raw.bookings.length);
      expect(t.places.length).toBe(raw.places.length);
      expect(t.places.filter((p) => p.areaId).length).toBe(raw.places.length);
      expect(t.toConfirm.map((q) => q.sources.length)).toEqual(raw.toConfirm.map((q: { sources: unknown[] }) => q.sources.length));
      expect(t.mapLists.length).toBe(raw.mapLists.length);
    });
  }
});
