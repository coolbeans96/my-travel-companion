import { useState } from 'preact/hooks';
import type { Stop, Trip } from '../../model/schema';
import { crossesMidnight, shiftStops, timeMoves, undoMoves, type TimeMove } from '../../logic/stops';
import { parseTime } from '../../logic/today';
import { saveDay } from '../itinerary/QuickStop';
import { toast } from '../../ui/dialogs';

const MOVES: [number, string, string][] = [
  [15, '+15m', '15 minutes later'],
  [30, '+30m', '30 minutes later'],
  [60, '+1hr', '1 hour later'],
  [-15, '−15m', '15 minutes earlier'],
  [-30, '−30m', '30 minutes earlier'],
];

/**
 * Move the rest of today's plan later (or earlier) in one tap, with undo,
 * behind one small button. `here` is the stop the clock says you're at, when
 * it isn't ticked off: you may not have reached it, so it can move too.
 * Stays on the page after a move even when nothing is next, for the undo.
 */
export function RunningLate({ trip, dayId, stops, next, here }: { trip: Trip; dayId: string; stops: Stop[]; next: number; here: number }) {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState<TimeMove[] | null>(null);
  // The stop ticked as not reached yet: by id, so it never carries over to another stop.
  const [notAt, setNotAt] = useState('');
  const hereStop = here >= 0 ? stops[here] : null;
  const include = !!hereStop && notAt === hereStop.id;
  const from = include ? here : next;
  const timed = from < 0 ? 0 : stops.slice(from).filter((s) => parseTime(s.time) !== null).length;
  const canMove = next >= 0 && stops.slice(next).some((s) => parseTime(s.time) !== null);
  if (!canMove && !last) return null;

  const shift = async (delta: number) => {
    if (crossesMidnight(stops, from, delta)) return toast('That would move a stop past midnight. Tap its time to change it instead.');
    let moves: TimeMove[] = [];
    await saveDay(trip.id, dayId, (d) => {
      const moved = shiftStops(d, from, delta);
      moves = timeMoves(d, moved);
      return moved;
    });
    setLast(moves);
    setNotAt('');
    toast(`${timed} stop${timed === 1 ? '' : 's'} moved ${Math.abs(delta)} min ${delta > 0 ? 'later' : 'earlier'}`);
  };
  const undo = async () => {
    if (!last) return;
    await saveDay(trip.id, dayId, (d) => undoMoves(d, last));
    setLast(null);
    toast('Times put back');
  };

  return (
    <div class="late">
      <div class="btnrow">
        {canMove && <button type="button" class="btn" aria-expanded={open} aria-controls="late-opts" onClick={() => setOpen(!open)}>Running late?</button>}
        {last && <button type="button" class="btn" onClick={undo}>Undo time change</button>}
      </div>
      {open && canMove && (
        <div id="late-opts" class="late-opts" role="group" aria-label="Move the rest of today’s times">
          <span>Move the next {timed === 1 ? 'stop' : `${timed} stops`}:</span>
          <div class="late-by">
            {MOVES.map(([delta, label, spoken]) => (
              <button key={delta} type="button" class="btn" aria-label={spoken} onClick={() => shift(delta)}>{label}</button>
            ))}
          </div>
          {hereStop && (
            <label class="late-here">
              <input type="checkbox" checked={include} onChange={(e) => setNotAt(e.currentTarget.checked ? hereStop.id : '')} />
              <span>I’m not at {hereStop.name} yet, move it too</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
