import { useEffect, useRef, useState } from 'preact/hooks';
import type { Day, Leg, Place, PlaceCategory, Stop, Trip } from '../../model/schema';
import { newId } from '../../model/util';
import { CATEGORY_LABEL, areaName } from '../../logic/itinerary';
import { SHOP_LIST } from '../../logic/shopping';
import { CAT_EMOJI } from '../places/Places';
import { updateTrip } from '../../db/trips';
import { addStop, blankLeg, dayEnds, endsAtHotel, hotelStop, removeStop, reorderStop, updateStop, type StopPatch } from '../../logic/stops';
import { coordsFromText, matchPlaces, readMapText } from '../../logic/places';
import { fmtClock, parseTime } from '../../logic/today';
import { confirmDialog, toast } from '../../ui/dialogs';
import { locateAndOffer, needsLookup, stopQuery } from './locate';
import { LinkPinNote, askForPin, type LatLng } from '../../ui/pins';

/** Save a change to one day's plan, then place any new or renamed stops on the map. */
export async function saveDay(tripId: string, dayId: string, fn: (d: Day) => Day) {
  let after: Day | undefined;
  await updateTrip(tripId, (t) => {
    t.days = t.days.map((d) => (d.id === dayId ? (after = fn(d)) : d));
  });
  if (after?.stops.some(needsLookup)) locateAndOffer(tripId, dayId);
}

/** Save the journey from stop k to stop k+1. */
export const saveLeg = (tripId: string, dayId: string, k: number, leg: Leg) =>
  updateTrip(tripId, (t) => {
    const day = t.days.find((x) => x.id === dayId);
    if (!day) return;
    while (day.legs.length <= k) day.legs.push(blankLeg());
    day.legs[k] = leg;
  });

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

/**
 * A stop's time in a form. A tap opens the phone's own time picker; "Type it"
 * switches to a text box for rough times and ranges ("~11:55", "17:00–18:30").
 */
export function TimeField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const t = parseTime(value);
  const clock = t !== null ? fmtClock(t) : '';
  // Plain clock times ("9:30", "21.00") use the picker; anything else ("~9:30", ranges, words) stays as typed.
  const [typing, setTyping] = useState(() => !!value.trim() && !(t !== null && /^\d{1,2}[:.]\d{2}$/.test(value.trim())));
  if (typing) {
    return (
      <>
        <input id={id} type="text" placeholder="e.g. ~11:30 or Morning" value={value} onInput={(e) => onChange(e.currentTarget.value)} />
        <button type="button" class="link tf-switch" onClick={() => { setTyping(false); onChange(clock); }}>Pick a time</button>
      </>
    );
  }
  return (
    <>
      <span class={`tpick${clock ? '' : ' empty'}`}>
        <span aria-hidden="true">{clock || '--:--'}</span>
        <input
          id={id}
          type="time"
          class="tfield"
          value={clock}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker?.();
            } catch {
              // Some browsers open it themselves or don't allow this.
            }
          }}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
        {clock && <button type="button" class="tclear" aria-label="Clear the time" onClick={() => onChange('')}>×</button>}
      </span>
      <button type="button" class="link tf-switch" onClick={() => setTyping(true)}>Type it instead</button>
    </>
  );
}

const CAT_ORDER: PlaceCategory[] = ['sight', 'food', 'shop', 'stay'];

/** Saved places grouped by type; within each type, those in the day's areas (★) come first. */
export function placesByType(trip: Trip, areaIds: string[]) {
  const near = (p: Place) => !!p.areaId && areaIds.includes(p.areaId);
  return CAT_ORDER.map((c) => ({
    category: c,
    places: trip.places
      .filter((p) => p.category === c)
      .sort((a, b) => Number(near(b)) - Number(near(a)) || a.name.localeCompare(b.name))
      .map((p) => ({ place: p, near: near(p) })),
  })).filter((g) => g.places.length);
}

/** Pick one of the trip's saved places, grouped by type. */
function PlacePicker({ trip, day, value, onPick, id }: { trip: Trip; day: Day; value: string; onPick: (id: string) => void; id: string }) {
  const groups = placesByType(trip, day.areaIds);
  const anyNear = groups.some((g) => g.places.some((x) => x.near));
  return (
    <div class="field">
      <label for={`qs-pick-${id}`}>From your places</label>
      <select id={`qs-pick-${id}`} value={value} onChange={(e) => onPick(e.currentTarget.value)}>
        <option value="">{anyNear ? 'Choose a saved place (★ = in this day’s areas)' : 'Choose a saved place, or type a new one below'}</option>
        {groups.map((g) => (
          <optgroup key={g.category} label={`${CAT_EMOJI[g.category]} ${CATEGORY_LABEL[g.category]} (${g.places.length})`}>
            {g.places.map(({ place: p, near }) => (
              <option key={p.id} value={p.id}>
                {near ? '★ ' : ''}{p.name}{p.areaId ? ` · ${areaName(trip, p.areaId)}` : ''}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/** Edit or add one stop without opening the whole day editor. `after`: a new stop goes right after this one ('' for the start of the day), or later if its time says so. */
export function StopForm({ trip, dayId, stop, after, onDone }: { trip: Trip; dayId: string; stop: Stop | null; after?: string; onDone: () => void }) {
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
  const afterPos = after !== undefined ? others.findIndex((s) => s.id === after) + 1 : 0;
  // New stops go before tonight's hotel when the day ends there.
  const startPos = after !== undefined ? afterPos : stop ? Math.max(0, day?.stops.findIndex((s) => s.id === stop.id) ?? 0) : others.length - (day && endsAtHotel(others, day.stay) ? 1 : 0);
  const [pos, setPos] = useState(startPos);
  const [posTouched, setPosTouched] = useState(false);
  /** Where a new stop at this time fits: before the first later stop, else at the end (before tonight's hotel if it has no time). */
  const posForTime = (time: string) => {
    const t = parseTime(time);
    if (t === null) return startPos;
    // It fits where it was asked for, unless it starts after the stop that follows.
    const follows = others[afterPos] && parseTime(others[afterPos].time);
    if (after !== undefined && (follows == null || follows >= t)) return afterPos;
    const k = others.findIndex((s) => (parseTime(s.time) ?? -1) > t);
    if (k >= 0) return Math.max(k, afterPos);
    const last = others[others.length - 1];
    return last && parseTime(last.time) === null ? startPos : others.length;
  };
  const [picked, setPicked] = useState<Place | null>(null);
  /** A pin added by hand in this form. */
  const [pin, setPin] = useState<LatLng | null>(null);
  const addPin = async () => {
    const c = await askForPin(f.name.trim() || 'this stop', f.name.trim() || readMapText(f.mapQuery).name);
    if (c) setPin(c);
  };
  const pickPlace = (pid: string) => {
    const p = trip.places.find((x) => x.id === pid) ?? null;
    setPicked(p);
    if (p) setF((old) => ({ ...old, name: p.name, mapQuery: p.url, notes: old.notes || (p.list === SHOP_LIST ? '' : p.note) }));
  };
  // A new stop's name finds saved places as you type, until one is picked.
  const matches = stop || !day || f.name === picked?.name
    ? []
    : matchPlaces(placesByType(trip, day.areaIds).flatMap((g) => g.places).sort((a, b) => Number(b.near) - Number(a.near)).map((x) => x.place), f.name);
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
    const moved = pos !== startPos;
    let before: Day | null = null;
    let withHotels = false;
    await saveDay(trip.id, dayId, (d) => {
      before = structuredClone(d);
      // A saved place brings its pin along, as long as its name wasn't changed to something else.
      const fromPlace = picked && picked.lat !== null && picked.lng !== null && f.name.trim() === picked.name
        ? { lat: picked.lat, lng: picked.lng, query: f.mapQuery.trim() || f.name.trim(), manual: true }
        : null;
      let n = stop ? updateStop(d, sid, f) : addStop(d, { id: sid, ...f, geo: fromPlace });
      // A pin added by hand here wins over a lookup by name.
      if (pin) n = { ...n, stops: n.stops.map((s) => (s.id === sid ? { ...s, geo: { ...pin, query: stopQuery(s), manual: true } } : s)) };
      if (stop ? moved : pos !== others.length) n = reorderStop(n, sid, pos);
      // The first stop of a day brings last night's and tonight's hotel along as its start and end.
      if (!stop && !d.stops.length) {
        const e = dayEnds(trip, dayId);
        if (e.end) n = addStop(n, hotelStop(trip, e.end));
        if (e.start) {
          const h = hotelStop(trip, e.start);
          n = reorderStop(addStop(n, h), h.id, 0);
        }
        withHotels = !!(e.start || e.end);
      }
      return n;
    });
    if (withHotels) {
      toast('Stop added, with your hotel as the start and end of the day');
      return onDone();
    }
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
          <TimeField
            id={`qs-time-${id}`}
            value={f.time}
            onChange={(v) => {
              setF((old) => ({ ...old, time: v }));
              if (!stop && !posTouched) setPos(posForTime(v));
            }}
          />
        </div>
        <div class="field">
          <label for={`qs-name-${id}`}>Place</label>
          <input type="text" ref={first} autoComplete="off" placeholder={!stop && trip.places.length ? 'Type to search' : 'e.g. Belém Tower'} {...bind('name')} />
        </div>
      </div>
      {matches.length > 0 && (
        <ul class="qs-matches" aria-label="Your saved places">
          {matches.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => pickPlace(p.id)}>
                <span aria-hidden="true">{CAT_EMOJI[p.category]}</span> <b>{p.name}</b>
                {p.areaId && <small>{areaName(trip, p.areaId)}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div class="field">
        <label for={`qs-mapQuery-${id}`}>Google Maps search or link (optional)</label>
        <input type="text" placeholder="Leave empty to search for the place name" {...bind('mapQuery')} />
        {coordsFromText(f.mapQuery) ? (
          <p class="hint">📍 Location read from the link.</p>
        ) : pin ? (
          <p class="hint">📍 Pin added by you. <button type="button" class="link" onClick={() => setPin(null)}>Remove</button></p>
        ) : (
          <LinkPinNote text={f.mapQuery} pinned={!!stop?.geo?.manual} onAdd={addPin} />
        )}
      </div>
      <div class="field">
        <label for={`qs-notes-${id}`}>Notes</label>
        <textarea rows={2} {...bind('notes')} />
      </div>
      {others.length > 0 && (
        <div class="field">
          <label for={`qs-pos-${id}`}>Position in the day</label>
          <select id={`qs-pos-${id}`} value={pos} onChange={(e) => { setPos(Number(e.currentTarget.value)); setPosTouched(true); }}>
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
