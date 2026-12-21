import { useEffect, useRef, useState } from 'preact/hooks';
import type { Day, Place, PlaceCategory, Stop, Trip } from '../../model/schema';
import { newId } from '../../model/util';
import { CATEGORY_LABEL, areaName } from '../../logic/itinerary';
import { SHOP_LIST } from '../../logic/shopping';
import { CAT_EMOJI } from '../places/Places';
import { updateTrip } from '../../db/trips';
import { addStop, removeStop, reorderStop, updateStop, type StopPatch } from '../../logic/stops';
import { coordsFromText } from '../../logic/places';
import { fmtClock, parseTime } from '../../logic/today';
import { confirmDialog, toast } from '../../ui/dialogs';
import { locateDay, needsLookup } from './locate';

/** Save a change to one day's plan, then place any new or renamed stops on the map. */
export async function saveDay(tripId: string, dayId: string, fn: (d: Day) => Day) {
  let after: Day | undefined;
  await updateTrip(tripId, (t) => {
    t.days = t.days.map((d) => (d.id === dayId ? (after = fn(d)) : d));
  });
  if (after?.stops.some(needsLookup) && navigator.onLine) {
    locateDay(tripId, dayId)
      .then(({ found, missed }) => {
        if (missed.length) toast(`Couldn’t find ${missed.join(', ')} on the map. Paste a Google Maps link for it.`);
        else if (found) toast('Added to the map');
      })
      .catch(() => undefined);
  }
}

/**
 * The stop's time, editable in place. Clock times (and no time yet) are a
 * time field: one tap opens the phone's own time picker. Times written as
 * words ("Morning") are a button that turns into a text box.
 */
export function TimeButton({ trip, dayId, stop }: { trip: Trip; dayId: string; stop: Stop }) {
  const t = parseTime(stop.time);
  const asText = !!stop.time.trim() && t === null;
  const shown = t !== null ? fmtClock(t) : '';
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<string | null>(null);
  const [editingText, setEditingText] = useState(false);
  const textIn = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editingText) textIn.current?.focus();
  }, [editingText]);

  const save = async (next: string) => {
    next = next.trim();
    if (next === stop.time.trim() || (t !== null && next === shown)) return;
    await saveDay(trip.id, dayId, (d) => updateStop(d, stop.id, { time: next }));
    toast(next ? `${stop.name}: ${next}` : `Time removed from ${stop.name}`);
  };
  // Pickers report every wheel turn on some phones: wait for the value to settle.
  const flush = () => {
    clearTimeout(timer.current);
    if (pending.current !== null) {
      const v = pending.current;
      pending.current = null;
      void save(v);
    }
  };
  const later = (v: string) => {
    pending.current = v;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 900);
  };
  useEffect(() => () => flush(), []);

  if (asText) {
    if (editingText) {
      return (
        <input
          ref={textIn}
          type="text"
          class="tbtn-in"
          defaultValue={stop.time}
          aria-label={`Time for ${stop.name}`}
          onBlur={(e) => {
            setEditingText(false);
            void save(e.currentTarget.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
            if (e.key === 'Escape') setEditingText(false);
          }}
        />
      );
    }
    return (
      <button type="button" class="tbtn" onClick={() => setEditingText(true)} aria-label={`${stop.time}, change time for ${stop.name}`}>
        {stop.time}
      </button>
    );
  }
  // The picker field sits invisibly on top of the time as the app writes it,
  // so the layout and 24-hour format don't depend on the phone's settings.
  return (
    <span class={shown ? 'twrap' : 'twrap empty'}>
      <span class="tshow" aria-hidden="true">{stop.time || '+ time'}</span>
      <input
        key={shown}
        type="time"
        class="tfield"
        defaultValue={shown}
        aria-label={shown ? `Time for ${stop.name}, ${shown}. Change it.` : `Add a time for ${stop.name}`}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker?.();
          } catch {
            // Some browsers open it themselves or don't allow this.
          }
        }}
        onChange={(e) => later(e.currentTarget.value)}
        onBlur={flush}
      />
    </span>
  );
}

const CAT_ORDER: PlaceCategory[] = ['sight', 'food', 'shop', 'stay'];

/** Pick one of the trip's saved places: those in the day's areas first, then the rest by category. */
function PlacePicker({ trip, day, value, onPick, id }: { trip: Trip; day: Day; value: string; onPick: (id: string) => void; id: string }) {
  const near = trip.places.filter((p) => p.areaId && day.areaIds.includes(p.areaId));
  const rest = trip.places.filter((p) => !near.includes(p));
  const byName = (a: Place, b: Place) => a.name.localeCompare(b.name);
  const opt = (p: Place) => (
    <option key={p.id} value={p.id}>
      {CAT_EMOJI[p.category]} {p.name}{p.areaId ? ` · ${areaName(trip, p.areaId).split(':')[0]}` : ''}
    </option>
  );
  return (
    <div class="field">
      <label for={`qs-pick-${id}`}>From your places</label>
      <select id={`qs-pick-${id}`} value={value} onChange={(e) => onPick(e.currentTarget.value)}>
        <option value="">Choose a saved place, or type a new one below</option>
        {near.length > 0 && <optgroup label="In this day’s areas">{[...near].sort(byName).map(opt)}</optgroup>}
        {CAT_ORDER.map((c) => {
          const ps = rest.filter((p) => p.category === c).sort(byName);
          return ps.length ? <optgroup key={c} label={CATEGORY_LABEL[c]}>{ps.map(opt)}</optgroup> : null;
        })}
      </select>
    </div>
  );
}

/** Edit or add one stop without opening the whole day editor. */
export function StopForm({ trip, dayId, stop, onDone }: { trip: Trip; dayId: string; stop: Stop | null; onDone: () => void }) {
  const [f, setF] = useState<Required<StopPatch>>({
    time: stop?.time ?? '',
    name: stop?.name ?? '',
    mapQuery: stop?.mapQuery ?? '',
    notes: stop?.notes ?? '',
  });
  const [err, setErr] = useState('');
  const id = stop?.id ?? 'new';
  const day = trip.days.find((d) => d.id === dayId);
  const others = (day?.stops ?? []).filter((s) => s.id !== stop?.id);
  const startPos = stop ? Math.max(0, day?.stops.findIndex((s) => s.id === stop.id) ?? 0) : others.length;
  const [pos, setPos] = useState(startPos);
  const [picked, setPicked] = useState<Place | null>(null);
  const pickPlace = (pid: string) => {
    const p = trip.places.find((x) => x.id === pid) ?? null;
    setPicked(p);
    if (p) setF((old) => ({ ...old, name: p.name, mapQuery: p.url, notes: old.notes || (p.list === SHOP_LIST ? '' : p.note) }));
  };
  const bind = (k: keyof typeof f) => ({
    id: `qs-${k}-${id}`,
    value: f[k],
    onInput: (e: Event) => {
      const v = (e.currentTarget as HTMLInputElement).value;
      setF((old) => ({ ...old, [k]: v }));
    },
  });
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const save = async (e: Event) => {
    e.preventDefault();
    if (!f.name.trim()) return setErr('Give the stop a name.');
    const sid = stop?.id ?? newId('s');
    const moved = pos !== (stop ? startPos : others.length);
    let before: Day | null = null;
    await saveDay(trip.id, dayId, (d) => {
      before = structuredClone(d);
      // A saved place brings its pin along, as long as its name wasn't changed to something else.
      const pin = picked && picked.lat !== null && picked.lng !== null && f.name.trim() === picked.name
        ? { lat: picked.lat, lng: picked.lng, query: f.mapQuery.trim() || f.name.trim(), manual: true }
        : null;
      let n = stop ? updateStop(d, sid, f) : addStop(d, { id: sid, ...f, geo: pin });
      if (moved) n = reorderStop(n, sid, pos);
      return n;
    });
    const undo = () => {
      const b = before;
      if (b) void saveDay(trip.id, dayId, () => b).then(() => toast('Put back'));
    };
    if (moved) toast(stop ? 'Stop moved' : 'Stop added', { label: 'Undo', run: undo });
    else toast(stop ? 'Stop saved' : 'Stop added');
    onDone();
  };
  const remove = async () => {
    if (!stop) return;
    if (!(await confirmDialog('Remove this stop?', <p>“{stop.name}” will be removed from this day.</p>, 'Remove stop', true))) return;
    let before: Day | null = null;
    await saveDay(trip.id, dayId, (d) => {
      before = structuredClone(d);
      return removeStop(d, stop.id);
    });
    toast('Stop removed', {
      label: 'Undo',
      run: () => {
        const b = before;
        if (b) void saveDay(trip.id, dayId, () => b).then(() => toast('Stop put back'));
      },
    });
    onDone();
  };

  return (
    <form class="qstop" onSubmit={save} noValidate aria-label={stop ? `Edit ${stop.name}` : 'Add a stop'}>
      {!stop && trip.places.length > 0 && day && <PlacePicker trip={trip} day={day} value={picked?.id ?? ''} onPick={pickPlace} id={id} />}
      <div class="grid3">
        <div class="field">
          <label for={`qs-time-${id}`}>Time</label>
          <input type="text" inputMode="text" placeholder="09:30" {...bind('time')} />
        </div>
        <div class="field">
          <label for={`qs-name-${id}`}>Place</label>
          <input type="text" ref={first} placeholder="e.g. Belém Tower" {...bind('name')} />
        </div>
      </div>
      <div class="field">
        <label for={`qs-mapQuery-${id}`}>Google Maps search or link (optional)</label>
        <input type="text" placeholder="Leave empty to search for the place name" {...bind('mapQuery')} />
        {coordsFromText(f.mapQuery) && <p class="hint">📍 Location read from the link.</p>}
      </div>
      <div class="field">
        <label for={`qs-notes-${id}`}>Notes</label>
        <textarea rows={2} {...bind('notes')} />
      </div>
      {others.length > 0 && (
        <div class="field">
          <label for={`qs-pos-${id}`}>Position in the day</label>
          <select id={`qs-pos-${id}`} value={pos} onChange={(e) => setPos(Number(e.currentTarget.value))}>
            {others.map((s, k) => (
              <option key={s.id} value={k}>{k === 0 ? 'First' : `${k + 1}`} — before {s.time ? `${s.time} ` : ''}{s.name}</option>
            ))}
            <option value={others.length}>{others.length + 1} — last, after {others[others.length - 1].name}</option>
          </select>
        </div>
      )}
      <p class="err" role="alert">{err}</p>
      <div class="btnrow">
        <button class="primary" type="submit">{stop ? 'Save' : 'Add stop'}</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        {stop && <button class="danger" type="button" style="margin-left:auto" onClick={remove}>Remove</button>}
      </div>
      <p class="hint">To change how you get between stops, use Edit day.</p>
    </form>
  );
}
