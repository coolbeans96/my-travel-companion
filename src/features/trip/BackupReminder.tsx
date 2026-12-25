import type { Trip } from '../../model/schema';
import { getMeta, setMeta } from '../../db/db';
import { getShare } from '../../sync/state';
import { useLive } from '../../db/live';
import { backupDue, snoozeUntil } from '../../logic/backup';
import { exportTrip } from '../trips/actions';

/** A slim "back up this trip" reminder. Shared trips too: a mistaken deletion there reaches everyone. */
export function BackupReminder({ trip }: { trip: Trip }) {
  const due = useLive(
    async () => {
      const share = await getShare(trip.id);
      const shared = !!share && !share.ended;
      // View-only: the people who can edit keep the backup.
      if (shared && share.role === 'viewer') return null;
      const d = backupDue(trip, await getMeta<number>(`exported:${trip.id}`), await getMeta<number>(`backupSnooze:${trip.id}`));
      return d && { ...d, shared };
    },
    [trip.id, trip.updatedAt],
  );
  if (!due) return null;
  return (
    <div class="backup" role="status">
      <p>
        <b>Back up this trip.</b> {due.never ? 'It has never been exported' : `Last backup ${due.days} days ago`}.{' '}
        {due.shared
          ? 'If someone in the group deletes something by mistake, it goes for everyone, so keep a copy outside the app.'
          : 'It lives only on this phone, so keep a copy in Files or send it to yourself.'}
      </p>
      <div class="btnrow">
        <button type="button" class="primary" onClick={() => exportTrip(trip)}>Export now</button>
        <button type="button" class="ghost" onClick={() => setMeta(`backupSnooze:${trip.id}`, snoozeUntil())}>Later</button>
      </div>
    </div>
  );
}
