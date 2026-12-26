import type { Booking, Trip } from '../../model/schema';
import { kindIcon, ticketTimes } from '../../logic/bookings';
import { daysLater, shapeOf } from '../../logic/bookingWhen';
import { tripHref } from '../../router';
import { StatusTag } from '../bookings/StatusTag';

/** A flight or train on a day's page: big departure and arrival times, like a boarding pass. */
export function TicketCard({ trip, b }: { trip: Trip; b: Booking }) {
  const { departs, arrives } = ticketTimes(b);
  const [out, back] = shapeOf(b) === 'hire' ? ['Pick-up', 'Return'] : ['Departs', 'Arrives'];
  const later = daysLater(trip, b);
  const href = tripHref(trip.id, 'bookings', b.id);
  return (
    <div class="tixcard">
      <a class="tc-head" href={href}>
        <span aria-hidden="true">{kindIcon(b.kind || b.title)}</span>
        <span class="t">{b.title}</span>
        <StatusTag status={b.status} booked />
      </a>
      {departs || arrives ? (
        <div class="tc-times">
          <div>
            <b>{departs ?? '—'}</b>
            <span>{b.from ? `${out} ${b.from}` : out}</span>
          </div>
          <span class="arrow" aria-hidden="true">→</span>
          <div class="to">
            <b>{arrives ?? '—'}</b>
            <span>{b.to ? `${back} ${b.to}` : back}{later > 0 && `, ${later === 1 ? 'the next day' : `${later} days later`}`}</span>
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
  const later = daysLater(trip, b);
  const name = b.title;
  return (
    <a class="tixline" href={tripHref(trip.id, 'bookings', b.id)}>
      <span aria-hidden="true">{kindIcon(b.kind || b.title)}</span>
      <span class="n">{name}</span>
      {departs || arrives ? (
        <span class="tm">{departs ?? '—'} → {arrives ?? '—'}{later > 0 && arrives && <small aria-label={later === 1 ? 'the next day' : `${later} days later`}> +{later}</small>}</span>
      ) : (
        b.dateLine && <span class="n">{b.dateLine}</span>
      )}
      <StatusTag status={b.status} booked />
    </a>
  );
}
