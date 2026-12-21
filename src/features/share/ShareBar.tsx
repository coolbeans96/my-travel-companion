import { useLive } from '../../db/live';
import { getShare } from '../../sync/state';
import { Requests, SyncStatus } from './SharePanel';

/** Top of a shared trip: join requests for the owner, a short note for members. */
export function ShareBar({ tripId }: { tripId: string }) {
  const share = useLive(async () => (await getShare(tripId)) ?? null, [tripId]);
  if (!share || share.ended) return null;
  if (share.role === 'owner') return <Requests tripId={tripId} shareId={share.shareId} />;
  return (
    <p class="sh-bar">
      Shared by <b>{share.ownerName || 'the trip owner'}</b>{share.role === 'viewer' ? ' · view only' : ''} · <SyncStatus tripId={tripId} />
    </p>
  );
}
