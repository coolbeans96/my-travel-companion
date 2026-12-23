import type { Booking, Trip } from '../../model/schema';
import { kindIcon, ticketTimes } from '../../logic/bookings';
import { tripHref } from '../../router';

/** A flight or train on a day's page: big departure and arrival times, like a boarding pass. */
export function TicketCard({ trip, b }: { trip: Trip; b: Booking }) {
  const { departs, arrives } = ticketTimes(b);
  const href = tripHref(trip.id, 'bookings', b.id);
  return (
    <div class="tixcard">
      <a class="tc-head" href={href}>
        <span aria-hidden="true">{kindIcon(b.kind || b.title)}</span>
        <span class="t">{b.title}</span>
        {b.status === 'todo' ? <span class="tag near">To book</span> : <span class="tag booked">✓ Booked</span>}
      </a>
      {departs || arrives ? (
        <div class="tc-times">
          <div>
            <b>{departs ?? '—'}</b>
            <span>{b.from ? `Departs ${b.from}` : 'Departs'}</span>
          </div>
          <span class="arrow" aria-hidden="true">→</span>
          <div class="to">
            <b>{arrives ?? '—'}</b>
            <span>{b.to ? `Arrives ${b.to}` : 'Arrives'}</span>
          </div>
        </div>
      ) : (
        b.dateLine && <p class="tc-line">{b.dateLine}</p>
      )}
    </div>
  );
}

/** The same in one line, for the trip overview. */
export function TicketLine({ trip, b }: { trip: Trip; b: Booking }) {
  const { departs, arrives } = ticketTimes(b);
  const name = b.title;
  return (
    <a class="tixline" href={tripHref(trip.id, 'bookings', b.id)}>
      <span aria-hidden="true">{kindIcon(b.kind || b.title)}</span>
      <span class="n">{name}</span>
      {departs || arrives ? (
        <span class="tm">{departs ?? '—'} → {arrives ?? '—'}</span>
      ) : (
        b.dateLine && <span class="n">{b.dateLine}</span>
      )}
      {b.status === 'todo' ? <span class="tag near">To book</span> : <span class="tag booked">✓ Booked</span>}
    </a>
  );
}
