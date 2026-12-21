import { describe, expect, it } from 'vitest';
import { backupDue, snoozeUntil } from '../src/logic/backup';

const DAY = 86_400_000;
const now = 1_900_000_000_000;
const trip = (createdDaysAgo: number, editedDaysAgo: number, id = 'trip1') => ({ id, createdAt: now - createdDaysAgo * DAY, updatedAt: now - editedDaysAgo * DAY });

describe('backup reminder', () => {
  it('reminds a week after creation when never exported', () => {
    expect(backupDue(trip(8, 1), undefined, undefined, now)).toEqual({ days: 8, never: true });
    expect(backupDue(trip(5, 1), undefined, undefined, now)).toBeNull();
  });
  it('only when there are changes since the last export', () => {
    expect(backupDue(trip(30, 5), now - 10 * DAY, undefined, now)).toEqual({ days: 10, never: false });
    expect(backupDue(trip(30, 12), now - 10 * DAY, undefined, now)).toBeNull();
  });
  it('never for the demo, and not while snoozed', () => {
    expect(backupDue(trip(30, 1, 'demo-lisbon-porto'), undefined, undefined, now)).toBeNull();
    expect(backupDue(trip(30, 1), undefined, snoozeUntil(now), now)).toBeNull();
    expect(backupDue(trip(30, 1), undefined, snoozeUntil(now - 4 * DAY), now)).not.toBeNull();
  });
});
