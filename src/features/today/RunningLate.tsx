import { useState } from 'preact/hooks';
import type { Stop, Trip } from '../../model/schema';
import { shiftStops } from '../../logic/stops';
import { parseTime } from '../../logic/today';
import { saveDay } from '../itinerary/QuickStop';
import { toast } from '../../ui/dialogs';

/** Move the rest of today's plan later (or earlier) in one tap, with undo. */
export function RunningLate({ trip, dayId, stops, from }: { trip: Trip; dayId: string; stops: Stop[]; from: number }) {
  const [last, setLast] = useState<{ from: number; delta: number } | null>(null);
  const timed = stops.slice(from).filter((s) => parseTime(s.time) !== null).length;
  if (from < 0 || !timed) return null;

  const shift = async (delta: number) => {
    await saveDay(trip.id, dayId, (d) => shiftStops(d, from, delta));
    setLast({ from, delta });
    toast(`${timed} stop${timed === 1 ? '' : 's'} moved ${Math.abs(delta)} min ${delta > 0 ? 'later' : 'earlier'}`);
  };
  const undo = async () => {
    if (!last) return;
    await saveDay(trip.id, dayId, (d) => shiftStops(d, last.from, -last.delta));
    setLast(null);
    toast('Times put back');
  };

  return (
    <div class="late" role="group" aria-label="Move the rest of today’s times">
      <span>Running late? Move the next {timed === 1 ? 'stop' : `${timed} stops`}:</span>
      <button type="button" class="btn" onClick={() => shift(15)}>+15 min</button>
      <button type="button" class="btn" onClick={() => shift(30)}>+30</button>
      <button type="button" class="btn" onClick={() => shift(60)}>+1 h</button>
      <button type="button" class="btn" onClick={() => shift(-15)} aria-label="15 minutes earlier">−15</button>
      {last && <button type="button" class="btn" onClick={undo}>Undo</button>}
    </div>
  );
}
