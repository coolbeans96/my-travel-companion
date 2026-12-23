import type { BookingStatus } from '../../model/schema';

/** "To book" or "To buy" beside a booking's name. Booked ones show nothing unless asked for with "booked". */
export function StatusTag({ status, booked = false }: { status: BookingStatus; booked?: boolean }) {
  if (status === 'todo') return <span class="tag near">To book</span>;
  if (status === 'buy') return <span class="tag buy">To buy</span>;
  return booked ? <span class="tag booked">✓ Booked</span> : null;
}
