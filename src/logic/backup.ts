import type { Trip } from '../model/schema';

const DAY = 86_400_000;
export const BACKUP_EVERY_DAYS = 7;

/**
 * Whether to remind about backing up a trip: it has changes that were never
 * exported, and the last backup (or the trip's creation) is a week old or more.
 * Returns the whole days since the last backup, or null for no reminder.
 */
export function backupDue(
  trip: Pick<Trip, 'id' | 'createdAt' | 'updatedAt'>,
  lastExport: number | undefined,
  snoozedUntil: number | undefined,
  now = Date.now(),
): { days: number; never: boolean } | null {
  if (trip.id.startsWith('demo-')) return null;
  if (snoozedUntil && snoozedUntil > now) return null;
  const since = lastExport ?? trip.createdAt;
  // A minute's grace: exporting doesn't count as a change.
  if (trip.updatedAt <= since + 60_000) return null;
  const days = Math.floor((now - since) / DAY);
  if (days < BACKUP_EVERY_DAYS) return null;
  return { days, never: lastExport === undefined };
}

export const snoozeUntil = (now = Date.now()) => now + 3 * DAY;
