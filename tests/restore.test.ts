import { describe, expect, it } from 'vitest';
import demo from '../src/model/demo-trip.json';
import { normalizeTrip } from '../src/model/validate';
import { splitTrip } from '../src/sync/model';
import { isUnchangedBackup, mergeIntoShared } from '../src/sync/importMerge';

const trip = () => normalizeTrip(structuredClone(demo));

describe('restoring a backup into a shared trip', () => {
  it('knows an unedited backup from a file someone edited', () => {
    const t = trip();
    expect(isUnchangedBackup(t, splitTrip(t))).toBe(true);
    const edited = structuredClone(t);
    edited.days[0].title = 'Edited in the file';
    expect(isUnchangedBackup(edited, splitTrip(t))).toBe(false);
    // Not exported from this phone: nothing to compare with.
    expect(isUnchangedBackup(t, null)).toBe(false);
  });

  it('brings back what was deleted, and drops what was added since', () => {
    const backup = trip();
    const now = structuredClone(backup);
    now.bookings = [];
    now.expenses = [{ ...now.expenses[0], id: 'later' }];
    now.days[0].stops = [];
    now.days[0].legs = [];
    now.name = 'Renamed by mistake';
    expect(splitTrip(mergeIntoShared(now, backup, null))).toEqual(splitTrip(backup));
  });
});
