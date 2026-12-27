import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Day, Leg, Place, Stop, Trip } from '../../model/schema';
import { newId } from '../../model/util';
import { SHOP_LIST } from '../../logic/shopping';
import { PlaceBox } from './PlaceBox';
import { updateTrip } from '../../db/trips';
import { addStop, blankLeg, dayEnds, endsAtHotel, hotelStop, removeStop, reorderStop, updateStop, type StopPatch } from '../../logic/stops';
import { coordsFromText, placePin, readMapText } from '../../logic/places';
import { geoAfterLink, nameFromShare, shareHint, tidyMapText } from '../../logic/stopLink';
import { fmtClock, parseTime } from '../../logic/today';
import { closeDialog, confirmDialog, toast } from '../../ui/dialogs';
import { MapLinkField } from '../../ui/MapLinkField';
import { guardLeaving } from '../../router';
import { keepLinkPin, locateAndOffer, needsLookup, stopQuery, type ShareHints } from './locate';
import type { LatLng } from '../../ui/pins';

/** Save a change to one day's plan, then place any new or renamed stops on the map. */
export async function saveDay(tripId: string, dayId: string, fn: (d: Day) => Day, hints?: ShareHints) {
  let after: Day | undefined;
  await updateTrip(tripId, (t) => {
    t.days = t.days.map((d) => (d.id === dayId ? (after = fn(d)) : d));
  });
  if (after?.stops.some(needsLookup)) locateAndOffer(tripId, dayId, hints);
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
 * A stop's time in a form: a tap opens the phone's own time picker. A rough
 * time or range already there ("~11:55", "17:00–18:30") shows as written and
 * stays until another is picked.
 */
export function TimeField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const t = parseTime(value);
  const clock = t !== null ? fmtClock(t) : '';
  const shown = clock && /^\d{1,2}[:.]\d{2}$/.test(value.trim()) ? clock : value.trim();
  return (
    <span class={`tpick${shown ? '' : ' empty'}`}>
      <span class="tp-shown" aria-hidden="true">{shown || '--:--'}</span>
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
      {shown && <button type="button" class="tclear" aria-label="Clear the time" onClick={() => onChange('')}>×</button>}
    </span>
  );
}

/** Edit or add one stop without opening the whole day editor. `after`: a new stop goes right after this one ('' for the start of the day), or later if its time says so. */
export function StopForm({ trip, dayId, stop, after, onDone }: { trip: Trip; dayId: string; stop: Stop | null; after?: string; onDone: () => void }) {
  // The stop as it was when the form opened, to save only what was changed here.
  const [opened] = useState({
    time: stop?.time ?? '',
    name: stop?.name ?? '',
    mapQuery: stop?.mapQuery ?? '',
    notes: stop?.notes ?? '',
  });
  const [f, setF] = useState(opened);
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
  /** A pin added by hand in this form, with the link it was added for. */
  const [added, setAdded] = useState<{ c: LatLng; mapQuery: string } | null>(null);
  const pin = added && !coordsFromText(f.mapQuery) && geoAfterLink({ mapQuery: added.mapQuery, geo: { ...added.c, query: '', manual: true } }, f.mapQuery) ? added.c : null;
  const setPin = (c: LatLng | null) => setAdded(c && { c, mapQuery: f.mapQuery });
  /** The name last filled in from a pasted share. */
  const filled = useRef('');
  const pickPlace = (p: Place) => {
    // A link pasted here stays when the saved place has none of its own.
    const justPasted = f.mapQuery !== opened.mapQuery && f.mapQuery !== picked?.url && readMapText(f.mapQuery).url ? f.mapQuery : '';
    setPicked(p);
    // A pin added by hand was for the place before.
    setPin(null);
    // A stop already in the plan keeps its own notes.
    setF((old) => ({ ...old, name: p.name, mapQuery: p.url || justPasted, notes: stop ? old.notes : old.notes || (p.list === SHOP_LIST ? '' : p.note) }));
  };
  const typeName = (name: string) => {
    // Back to the stop's own name after a pick: it gets its own link and pin back too.
    if (stop && picked && name === opened.name) {
      setPicked(null);
      setPin(null);
      setF((old) => ({ ...old, name, mapQuery: opened.mapQuery }));
    } else setF((old) => ({ ...old, name }));
  };
  // A saved place brings its pin along, as long as its name wasn't changed to something else.
  const pickedPin = picked && f.name.trim() === picked.name ? placePin(picked) : null;
  /** The link and pin that belong together: the picked place's, or the stop's own. */
  const base = picked ? { mapQuery: picked.url, geo: pickedPin } : { mapQuery: opened.mapQuery, geo: stop?.geo ?? null };
  const geo = geoAfterLink(base, f.mapQuery);
  /** What the link box is saved as. Left exactly as it was if it wasn't touched. */
  const mapQuery = f.mapQuery === opened.mapQuery ? opened.mapQuery : tidyMapText(f.mapQuery);
  const onMap = !!geo && !needsLookup(keepLinkPin({ id, time: '', notes: '', name: f.name, mapQuery, geo }, picked ? null : stop));
  const changeLink = (v: string) => {
    const name = nameFromShare(f.name, filled.current, v);
    if (name) filled.current = name;
    setF((old) => ({ ...old, mapQuery: v, name: name || old.name }));
  };

  // Leaving with Back or a link asks first when something was typed.
  const busy = useRef(false);
  const dirty = useRef(false);
  dirty.current = !!pin || !!picked || pos !== startPos || (Object.keys(f) as (keyof typeof f)[]).some((k) => f[k] !== opened[k]);
  useLayoutEffect(() => guardLeaving(() => {
    const leave = () => { closeDialog(); return true; };
    if (busy.current || !dirty.current) return leave();
    return confirmDialog('Leave without saving?', <p>Your changes to this stop haven’t been saved.</p>, 'Leave without saving', true).then((ok) => ok && leave());
  }), []);

  const save = async (e: Event) => {
    e.preventDefault();
    if (!f.name.trim()) return setErr('Give the stop a name.');
    if (busy.current) return;
    const sid = stop?.id ?? newId('s');
    const moved = pos !== startPos;
    const patch: StopPatch = Object.fromEntries(Object.entries({ ...f, mapQuery }).filter(([k, v]) => v !== opened[k as keyof typeof f]));
    // A picked place replaces the old pin; one without a pin is looked up by name.
    if (picked || geo !== base.geo) patch.geo = geo;
    if (stop && !moved && !pin && !Object.keys(patch).length) return onDone();
    busy.current = true;
    let before: Day | null = null;
    let withHotels = false;
    await saveDay(trip.id, dayId, (d) => {
      before = structuredClone(d);
      const was = d.stops.find((s) => s.id === sid);
      let n = stop ? updateStop(d, sid, patch) : addStop(d, { id: sid, ...f, mapQuery, geo });
      if (stop && !picked) n = { ...n, stops: n.stops.map((s) => (s.id === sid ? keepLinkPin(s, was) : s)) };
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
    }, { [sid]: shareHint(f.mapQuery) }).finally(() => { busy.current = false; });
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
      <PlaceBox trip={trip} areaIds={day?.areaIds ?? []} id={`qs-name-${id}`} value={f.name} own={stop ? opened.name : undefined} autoFocus onType={typeName} onPick={pickPlace} />
      <MapLinkField
        id={`qs-mapQuery-${id}`}
        value={f.mapQuery}
        name={f.name}
        pin={pin}
        pinned={onMap}
        hint="Optional. The name is filled in from it when the share includes it."
        onInput={changeLink}
        onPin={setPin}
      />
      <div class={`timerow${f.time.trim().length > 5 ? ' long' : ''}`}>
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
      {others.length > 0 && (
        <div class="field">
          <label for={`qs-pos-${id}`}>Position</label>
          <select id={`qs-pos-${id}`} value={pos} onChange={(e) => { setPos(Number(e.currentTarget.value)); setPosTouched(true); }}>
            {others.map((s, k) => (
              <option key={s.id} value={k}>{k === 0 ? 'First' : `${k + 1}`} — before {s.time ? `${s.time} ` : ''}{s.name}</option>
            ))}
            <option value={others.length}>{others.length + 1} — last, after {others[others.length - 1].name}</option>
          </select>
        </div>
      )}
      </div>
      <div class="field">
        <label for={`qs-notes-${id}`}>Notes</label>
        <textarea id={`qs-notes-${id}`} rows={2} value={f.notes} onInput={(e) => { const notes = e.currentTarget.value; setF((old) => ({ ...old, notes })); }} />
      </div>
      <p class="err" role="alert">{err}</p>
      <div class="viewbtns formbtns">
        <button class="primary" type="submit">{stop ? 'Save' : 'Add stop'}</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        {stop && <button class="danger" type="button" onClick={remove}>Remove</button>}
      </div>
    </form>
  );
}
