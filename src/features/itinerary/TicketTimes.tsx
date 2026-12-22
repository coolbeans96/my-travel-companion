import type { Trip } from '../../model/schema';
import { kindIcon, travelBookings } from '../../logic/bookings';
import { tripHref } from '../../router';

/** A day's flights and trains with their times (the booking's top line), highlighted. */
export function TicketTimes({ trip, dayId }: { trip: Trip; dayId: string }) {
  const bs = travelBookings(trip, dayId);
  if (!bs.length) return null;
  return (
    <ul class="tix" aria-label="Booked travel">
      {bs.map((b) => (
        <li key={b.id}>
          <span class="ic" aria-hidden="true">{kindIcon(b.kind || b.title)}</span>
          <span>
            <a href={tripHref(trip.id, 'bookings', b.id)}><b>{b.title}</b></a>
            {b.status === 'todo' && <> <span class="tag near">To book</span></>}
            {b.dateLine && <span class="when">{b.dateLine}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
