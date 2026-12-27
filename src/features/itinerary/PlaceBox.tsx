import { useEffect, useRef, useState } from 'preact/hooks';
import type { Place, Trip } from '../../model/schema';
import { areaName } from '../../logic/itinerary';
import { KIND_LABEL, kindOf, type PlaceKind } from '../../logic/placeKinds';
import { matchPlaces } from '../../logic/places';
import { KIND_EMOJI } from '../places/Places';

const KIND_ORDER: PlaceKind[] = ['sight', 'food', 'shop', 'stay', 'other'];

/** Saved places grouped by type; within each type, those in the day's areas (★) come first. */
function placesByType(trip: Trip, areaIds: string[], order: PlaceKind[]) {
  const near = (p: Place) => !!p.areaId && areaIds.includes(p.areaId);
  return order.map((c) => ({
    kind: c,
    places: trip.places
      .filter((p) => kindOf(p) === c)
      .sort((a, b) => Number(near(b)) - Number(near(a)) || a.name.localeCompare(b.name))
      .map((p) => ({ place: p, near: near(p) })),
  })).filter((g) => g.places.length);
}

/**
 * A stop's place: type any name, with matching saved places listed below, or
 * tap ▾ for the whole saved list. The lists are part of the page: Android shows
 * a browser's own suggestions only above the keyboard, and only the matches.
 */
export function PlaceBox({ trip, areaIds, id, value, own, autoFocus = false, label = 'Place', placeholder, order = KIND_ORDER, onType, onPick }: {
  trip: Trip;
  label?: string;
  placeholder?: string;
  /** Which types of place come first. */
  order?: PlaceKind[];
  areaIds: string[];
  id: string;
  value: string;
  /** The stop's name before it was changed here, offered back after a pick. */
  own?: string;
  autoFocus?: boolean;
  onType: (name: string) => void;
  onPick: (p: Place) => void;
}) {
  /** The name nothing is suggested for: as it was, or as picked. */
  const [settled, setSettled] = useState(value);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, []);
  useEffect(() => {
    if (open) field.current?.scrollIntoView({ block: 'center' });
  }, [open]);

  const pick = (p: Place) => {
    setSettled(p.name);
    setOpen(false);
    onPick(p);
  };
  const row = (p: Place, near: boolean) => (
    <li key={p.id}>
      <button type="button" onClick={() => pick(p)}>
        <span aria-hidden="true">{KIND_EMOJI[kindOf(p)]}</span> <b>{p.name}</b>
        {(p.areaId || near) && <small>{[p.areaId && areaName(trip, p.areaId), near && '★ this day’s areas'].filter(Boolean).join(' · ')}</small>}
      </button>
    </li>
  );
  const groups = open || value !== settled ? placesByType(trip, areaIds, order) : [];
  const all = groups.flatMap((g) => g.places);
  const isNear = new Set(all.filter((x) => x.near).map((x) => x.place.id));
  const matches = open || value === settled || value === own
    ? []
    : matchPlaces([...all].sort((a, b) => Number(b.near) - Number(a.near)).map((x) => x.place), value);

  return (
    <div class="field" ref={field}>
      <label for={id}>{label}</label>
      <div class="pb">
        <input
          id={id}
          ref={input}
          type="text"
          autoComplete="off"
          placeholder={placeholder ?? (trip.places.length ? 'Type a name, or tap ▾' : 'e.g. Belém Tower')}
          value={value}
          onInput={(e) => {
            setOpen(false);
            onType(e.currentTarget.value);
          }}
        />
        {trip.places.length > 0 && (
          <button
            type="button"
            class="pb-open"
            aria-expanded={open}
            aria-label="Choose from your list"
            onClick={() => {
              input.current?.blur();
              setOpen(!open);
            }}
          >
            {open ? '▴' : '▾'}
          </button>
        )}
      </div>
      {own && value !== own && value === settled && !open && (
        <button type="button" class="link" onClick={() => { setSettled(own); onType(own); }}>Put “{own}” back</button>
      )}
      {matches.length > 0 && <ul class="qs-matches" aria-label="Saved matches">{matches.map((p) => row(p, isNear.has(p.id)))}</ul>}
      {open && (
        <div class="pb-list">
          {groups.map((g) => (
            <section key={g.kind} aria-label={KIND_LABEL[g.kind]}>
              <h4>{KIND_EMOJI[g.kind]} {KIND_LABEL[g.kind]} ({g.places.length})</h4>
              <ul>{g.places.map((x) => row(x.place, x.near))}</ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
