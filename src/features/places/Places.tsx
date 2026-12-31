import { PageHead } from '../../ui/PageHead';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Place, Trip } from '../../model/schema';
import { newId, safeUrl } from '../../model/util';
import { updateTrip } from '../../db/trips';
import { areaName, placeUrl, todayIndex } from '../../logic/itinerary';
import { PlacesFileError, daysForArea, matchArea, readMapText } from '../../logic/places';
import { KINDS, KIND_LABEL, areasByDay, kindOf, searchPlaces, setKind, type PlaceKind } from '../../logic/placeKinds';
import { placeEdited } from '../../logic/shopping';
import { findPlace } from '../../ui/findPlace';
import { AddPinButton, offerPins, type LatLng } from '../../ui/pins';
import { MapLinkField } from '../../ui/MapLinkField';
import { useFormPage } from '../../ui/useFormPage';
import { ask, closeDialog, confirmDialog, toast } from '../../ui/dialogs';
import { pickFile } from '../../ui/files';
import { PinPicker } from '../../ui/map/PinPicker';
import { TripMap } from '../../ui/map/TripMap';
import { directionsTo, type MapPoint } from '../../ui/map/types';
import { tripHref } from '../../router';
import { importPlaces } from './importPlaces';
import { AreasPanel } from './AreasPanel';

export const KIND_COLOR: Record<PlaceKind, string> = { food: '#d9480f', sight: '#2f6db0', shop: '#7b2cbf', stay: '#2b8a3e', other: '#5b6878' };
export const KIND_EMOJI: Record<PlaceKind, string> = { food: '🍜', sight: '📸', shop: '🛍️', stay: '🏨', other: '📌' };
/** On the buttons, and for one place in a list. */
const KIND_SHORT: Record<PlaceKind, string> = { food: 'Food', sight: 'Sights', shop: 'Shops', stay: 'Hotels', other: 'Others' };
const KIND_ONE: Record<PlaceKind, string> = { food: 'Food', sight: 'Sight', shop: 'Shop', stay: 'Hotel or transport', other: 'Other' };

const PIN_KINDS = KINDS.map((k) => [k, KIND_SHORT[k], KIND_COLOR[k]] as const);

/** A remembered list of folded headings. */
function readFolded(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function placePoint(trip: Trip, p: Place, dim = false): MapPoint | null {
  if (p.lat === null || p.lng === null) return null;
  return {
    id: p.id,
    lat: p.lat,
    lng: p.lng,
    kind: 'place',
    title: p.name,
    subtitle: [KIND_LABEL[kindOf(p)], areaName(trip, p.areaId), p.note].filter(Boolean).join(' · '),
    badge: KIND_EMOJI[kindOf(p)],
    color: KIND_COLOR[kindOf(p)],
    dim: dim || p.visited,
    links: [
      { label: 'Directions', href: directionsTo(p.lat, p.lng) },
      { label: 'Google Maps', href: placeUrl(trip, p) },
    ],
  };
}

type Sort = 'area' | 'name';

/** `sub` is the id of the place being edited, or 'new'. The form has its own address: see useFormPage. */
export function Places({ trip, sub = '' }: { trip: Trip; sub?: string }) {
  const [kind, setKindShown] = useState<PlaceKind | ''>('');
  const [near, setNear] = useState(false);
  const [todo, setTodo] = useState(false);
  const [q, setQ] = useState('');
  const [showMap, setShowMap] = useState(() => localStorage.getItem('tc.plmap3') !== 'off');
  const [sort, setSort] = useState<Sort>(() => (localStorage.getItem('tc.plsort') === 'name' ? 'name' : 'area'));
  /** What was searched for, once typing pauses: the map then moves to what was found. */
  const [sought, setSought] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSought(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);
  /** Types left out while the map is on, there and in the list below it. Without the map the row of types does this, one at a time. */
  const [mapHidden, setMapHidden] = useState<PlaceKind[]>([]);
  /** The place tapped on the map. */
  const [picked, setPicked] = useState('');
  // Folded areas (see areaKey). Remembered on this device.
  const [closed, setClosed] = useState(() => readFolded('tc.plareas2'));
  // While searching or filtering every area with a match starts open, and folding is not remembered.
  const [closedNow, setClosedNow] = useState<string[]>([]);
  const ti = todayIndex(trip);
  const todayAreas = ti >= 0 ? trip.days[ti].areaIds : [];
  const nearToday = near && ti >= 0;
  const filtering = !!kind || nearToday || todo || !!q.trim() || mapHidden.length > 0;
  useEffect(() => setClosedNow([]), [kind, nearToday, todo, q, mapHidden]);
  const areaKey = (areaId: string) => `${trip.id}/${areaId}`;
  const areaOpen = (areaId: string) => !(filtering ? closedNow : closed).includes(areaKey(areaId));
  const setAreasOpen = (areaIds: string[], open: boolean) => {
    const keys = areaIds.map(areaKey);
    const next = (was: string[]) => (open ? was.filter((x) => !keys.includes(x)) : [...new Set([...was, ...keys])]);
    if (filtering) return setClosedNow(next);
    setClosed(next(closed));
    remember('tc.plareas2', JSON.stringify(next(closed)));
  };
  const flipMap = () => {
    remember('tc.plmap3', showMap ? 'off' : 'on');
    // A type chosen in one view stays chosen in the other.
    const left = KINDS.filter((k) => counts[k] && !mapHidden.includes(k));
    setMapHidden(!showMap && kind ? KINDS.filter((k) => k !== kind) : []);
    setKindShown(showMap && mapHidden.length && left.length === 1 ? left[0] : '');
    setShowMap(!showMap);
  };
  const pickSort = (s: Sort) => {
    remember('tc.plsort', s);
    setSort(s);
  };
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // The place as it was when the form opened: it stays open if someone else deletes it meanwhile.
  const held = useRef<Place | null>(null);
  if (held.current?.id !== sub) held.current = trip.places.find((p) => p.id === sub) ?? null;
  const editing = sub === 'new' ? 'new' : held.current;
  const page = useFormPage({ open: editing ? sub : '', home: tripHref(trip.id, 'places'), what: 'this place' });
  const edit = (id: string) => page.enter(tripHref(trip.id, 'places', id));

  const shown = useMemo(
    () => searchPlaces(trip, q).filter((p) => (!kind || kindOf(p) === kind) && (!nearToday || todayAreas.includes(p.areaId)) && (!todo || !p.visited)),
    [trip, kind, nearToday, todo, q, todayAreas.join()],
  );
  const counts = useMemo(() => {
    const c: Record<PlaceKind, number> = { food: 0, sight: 0, shop: 0, stay: 0, other: 0 };
    for (const p of trip.places) c[kindOf(p)]++;
    return c;
  }, [trip.places]);
  /** What the list shows. Nothing is in `mapHidden` while the map is off. */
  const listed = useMemo(() => shown.filter((p) => !mapHidden.includes(kindOf(p))), [shown, mapHidden]);
  const allPins = useMemo(() => shown.map((p) => placePoint(trip, p)).filter((x): x is MapPoint => !!x), [shown, trip]);
  const pinCounts = useMemo(() => {
    const c: Record<PlaceKind, number> = { food: 0, sight: 0, shop: 0, stay: 0, other: 0 };
    for (const p of shown) if (p.lat !== null && p.lng !== null) c[kindOf(p)]++;
    return c;
  }, [shown]);
  const points = useMemo(
    () => listed.map((p) => placePoint(trip, p)).filter((x): x is MapPoint => !!x).map((x) => (x.id === picked ? { ...x, color: '#c8302a', dim: false } : x)),
    [listed, trip, picked],
  );

  // Leaving with Back takes the Import pop-up away too.
  const asking = useRef(false);
  useEffect(() => () => { if (asking.current) closeDialog(); }, []);
  const doImport = async () => {
    asking.current = true;
    const go = await ask('Import from Google Maps', <ImportHelp />, [
      { label: 'Cancel', value: false, kind: 'ghost' },
      { label: 'Choose file', value: true, kind: 'primary' },
    ]);
    asking.current = false;
    if (!go) return;
    const f = await pickFile('.csv,.kml,.kmz,.json,.geojson,text/csv,application/json,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz');
    if (!f) return;
    setBusy(true);
    setMsg(`Reading ${f.name}…`);
    try {
      setMsg(await importPlaces(trip, f));
    } catch (e) {
      console.error(e);
      setMsg(e instanceof PlacesFileError ? e.message : 'Couldn’t read that file. Use a CSV, KML, KMZ or GeoJSON export from Google Maps.');
    } finally {
      setBusy(false);
    }
  };

  if (editing) return <PlaceEditor key={sub} trip={trip} place={editing === 'new' ? null : editing} onDone={page.close} onDirty={page.onDirty} />;

  const visited = trip.places.filter((p) => p.visited).length;
  const known = new Set(trip.areas.map((a) => a.id));
  // Visited places go to the bottom of their area.
  const groups = [...areasByDay(trip), '']
    .map((aid) => ({
      aid,
      ps: listed
        .filter((p) => (aid ? p.areaId === aid : !known.has(p.areaId)))
        .sort((x, y) => Number(x.visited) - Number(y.visited) || x.name.localeCompare(y.name)),
    }))
    .filter((g) => g.ps.length);
  const anyOpen = groups.some((g) => areaOpen(g.aid));
  const sel = listed.find((p) => p.id === picked);
  const off = listed.filter((p) => !points.some((x) => x.id === p.id)).sort((x, y) => x.name.localeCompare(y.name));

  return (
    <section aria-labelledby="pl-h">
      <PageHead
        tab="places"
        id="pl-h"
        title="Places"
        class="pl-hero"
        fact={trip.places.length ? `${trip.places.length} saved${visited ? `, ${visited} visited` : ''}` : 'Nothing saved yet'}
        action={<button type="button" class="primary" aria-label="Add place" onClick={() => edit('new')}>Add</button>}
      >
        <div class="hd-tools">
          {trip.places.length > 0 && (
            <input type="search" aria-label="Search places" placeholder="Search places or areas" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
          )}
          <button type="button" class="ghost" onClick={doImport} disabled={busy}>{busy ? 'Importing…' : 'Import'}</button>
        </div>
      </PageHead>
      {msg && <p class="imp-msg" role="status">{msg} <button type="button" class="link" onClick={() => setMsg('')}>Dismiss</button></p>}

      {!trip.places.length && <p class="placeholder">Save restaurants, sights and shops here. They show on the days you’re nearby.</p>}

      {trip.places.length > 0 && (
        <>
          {!showMap && <div class="pl-kinds" role="group" aria-label="Type">
            {KINDS.map((k) => (
              <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKindShown(kind === k ? '' : k)} disabled={!counts[k] && kind !== k}>
                <span class="em" aria-hidden="true">{KIND_EMOJI[k]}</span>
                <span>{KIND_SHORT[k]}</span> <small>{counts[k]}</small>
              </button>
            ))}
          </div>}
          <div class="pl-show" role="group" aria-label="Show">
            {ti >= 0 && <button type="button" aria-pressed={near} onClick={() => setNear(!near)}>Near today</button>}
            <button type="button" aria-pressed={todo} onClick={() => setTodo(!todo)}>Not visited</button>
            <button type="button" aria-pressed={showMap} onClick={flipMap}>Map</button>
          </div>

          {!shown.length ? (
            <p class="placeholder">Nothing matches. <button type="button" class="link" onClick={() => { setKindShown(''); setNear(false); setTodo(false); setQ(''); setMapHidden([]); }}>Show all places</button></p>
          ) : (
            <>
              {showMap && <>
                <TripMap points={points} label="Map of your places" height={228} view={`${trip.id}/${sought}`} area={allPins} onSelect={setPicked} empty="None of these places has a location yet. Add a pin to show one here.">
                  <PinPicker kinds={PIN_KINDS} counts={pinCounts} hidden={mapHidden} onChange={setMapHidden} />
                </TripMap>
                <div aria-live="polite">
                  {sel && points.some((x) => x.id === sel.id) ? (
                    <ul class="pl-list pl-sel">
                      <PlaceRow key={sel.id} trip={trip} p={sel} withArea directions onEdit={() => edit(sel.id)} />
                    </ul>
                  ) : !points.length && listed.length < shown.length && <p class="hint">Hidden by the filter. <button type="button" class="link" onClick={() => setMapHidden([])}>Show all types</button></p>}
                </div>
                {points.length > 0 && off.length > 0 && (
                  <details class="pl-off">
                    <summary>{off.length} not on the map</summary>
                    <ul class="pl-list">
                      {off.map((p) => <PlaceRow key={p.id} trip={trip} p={p} withArea onEdit={() => edit(p.id)} />)}
                    </ul>
                  </details>
                )}
              </>}
              {listed.length > 0 && <div class="pl-sort">
                <label>Sort: <select value={sort} onChange={(e) => pickSort(e.currentTarget.value as Sort)}>
                  <option value="area">By area</option>
                  <option value="name">A to Z</option>
                </select></label>
                {sort === 'area' && <button type="button" class="link" onClick={() => setAreasOpen(groups.map((g) => g.aid), !anyOpen)}>{anyOpen ? 'Compact' : 'Expand'}</button>}
              </div>}
              {sort === 'name' ? (
                <ul class="pl-list">
                  {[...listed].sort((x, y) => x.name.localeCompare(y.name)).map((p) => <PlaceRow key={p.id} trip={trip} p={p} withArea onEdit={() => edit(p.id)} />)}
                </ul>
              ) : groups.map(({ aid, ps }) => {
                const open = areaOpen(aid);
                return (
                  <div key={aid || 'none'} class="pl-area">
                    <h3>
                      <button type="button" class="pl-fold" aria-expanded={open} onClick={() => setAreasOpen([aid], !open)}>
                        <span>{aid ? areaName(trip, aid) : 'No area yet'} <small>{ps.length}</small></span>
                        <span class="mark" aria-hidden="true">{open ? '▾' : '▸'}</span>
                      </button>
                    </h3>
                    <DayLinks trip={trip} areaId={aid} today={ti + 1} />
                    <ul class="pl-list" hidden={!open}>
                      {ps.map((p) => <PlaceRow key={p.id} trip={trip} p={p} onEdit={() => edit(p.id)} />)}
                    </ul>
                  </div>
                );
              })}
            </>
          )}
        </>
      )}

      <AreasPanel trip={trip} />
    </section>
  );
}

/** Storage may be full or blocked: the choice then lasts until the app closes. */
function remember(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* fine */ }
}

function ImportHelp() {
  return (
    <div class="imp-help">
      <p>Choose the file you saved from Google Maps. Places already in this trip are skipped.</p>
      <details>
        <summary>How do I get that file?</summary>
        <ul>
          <li><b>Saved lists</b> (Want to go, Favourites, your own lists): go to <a href="https://takeout.google.com" target="_blank" rel="noopener">Google Takeout</a>, choose only <b>Saved</b>, and export. Each list arrives as a CSV file. Import the ones for this trip.</li>
          <li><b>Starred places</b>: in Takeout choose <b>Maps (your places)</b>; import <i>Saved Places.json</i>.</li>
          <li><b>A My Maps map</b>: open it on a computer, menu ⋮ → <b>Export to KML/KMZ</b>. Each layer becomes a list.</li>
        </ul>
        <p class="hint">CSV lists often lack exact locations: those places are listed but can’t be placed on the map.</p>
      </details>
      <p class="hint">Only one place? Use Add place and paste its Google Maps link.</p>
    </div>
  );
}

function DayLinks({ trip, areaId, today }: { trip: Trip; areaId: string; today: number }) {
  const days = daysForArea(trip, areaId);
  if (!days.length) return null;
  return (
    <p class="pl-days">
      {days.map((n) => (
        <a key={n} class={n === today ? 'now' : ''} href={tripHref(trip.id, 'itinerary', String(n))}>{n === today ? `Today, Day ${n}` : `Day ${n}`}</a>
      ))}
    </p>
  );
}

/** A long line under a name is cut short; tapping it shows the rest. */
function PlaceNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (text.length <= 34) return <small>{text}</small>;
  return (
    <button type="button" class={`pl-note${open ? ' open' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>{text}</button>
  );
}

function PlaceRow({ trip, p, withArea, directions, onEdit }: { trip: Trip; p: Place; withArea?: boolean; directions?: boolean; onEdit: () => void }) {
  const toggle = (v: boolean) =>
    updateTrip(trip.id, (t) => {
      const x = t.places.find((y) => y.id === p.id);
      if (x) x.visited = v;
    });
  const about = [KIND_ONE[kindOf(p)], withArea && areaName(trip, p.areaId), p.areaGuessed && p.areaId && 'area guessed', p.note].filter(Boolean).join(' · ');
  return (
    <li class={`pl-row${p.visited ? ' done' : ''}`}>
      <label class="hit"><input type="checkbox" checked={p.visited} onChange={(e) => toggle(e.currentTarget.checked)} aria-label={`Visited ${p.name}`} /></label>
      <div class="pl-main">
        <a href={placeUrl(trip, p)} target="_blank" rel="noopener">{p.name}</a>
        {directions ? <small>{about}</small> : <PlaceNote text={about} />}
        {directions && p.lat !== null && p.lng !== null && <a class="pl-go" href={directionsTo(p.lat, p.lng)} target="_blank" rel="noopener">Directions</a>}
      </div>
      {p.lat === null && <AddPinButton name={p.name} onPin={(c) => pinPlace(trip.id, p.id, c)} />}
      <button type="button" class="roundbtn" onClick={onEdit} aria-label={`Edit ${p.name}`} title="Edit">✎</button>
    </li>
  );
}

/** Pin a saved place by hand. A guessed area is worked out again from the pin. */
export async function pinPlace(tripId: string, placeId: string, c: LatLng) {
  await updateTrip(tripId, (t) => {
    const p = t.places.find((x) => x.id === placeId);
    if (!p) return;
    p.lat = c.lat;
    p.lng = c.lng;
    if (p.areaGuessed || !p.areaId) {
      const m = matchArea(t.areas, { name: p.name, address: '', lat: p.lat, lng: p.lng });
      p.areaId = m.areaId;
      p.areaGuessed = m.guessed;
    }
  });
  toast('Pin added');
}

/** `onDirty` hears whether the form holds anything not saved yet. */
function PlaceEditor({ trip, place, onDone, onDirty }: { trip: Trip; place: Place | null; onDone: () => void; onDirty: (dirty: boolean) => void }) {
  const [name, setName] = useState(place?.name ?? '');
  const [kind, setKindPicked] = useState<PlaceKind>(place ? kindOf(place) : 'food');
  const [areaId, setAreaId] = useState(place?.areaId ?? '');
  const [note, setNote] = useState(place?.note ?? '');
  const [link, setLink] = useState(place?.url ?? '');
  const [err, setErr] = useState('');
  /** A pin added by hand in this form. */
  const [pin, setPin] = useState<LatLng | null>(null);
  /** Set while saving, so a second tap can't add the place twice. */
  const busy = useRef(false);
  const now = JSON.stringify([name, kind, areaId, note, link, pin]);
  const [atStart] = useState(now);
  useLayoutEffect(() => onDirty(now !== atStart), [now]);
  const pid = place?.id ?? 'new';
  // Fill in the name from a pasted share or link, unless it was typed by hand.
  const changeLink = (v: string) => {
    const typedByHand = !!name && name !== readMapText(link).name;
    const now = readMapText(v);
    if (!typedByHand && now.url && now.name) setName(now.name);
    // A pin added by hand belongs to the link it was added for.
    if (now.url !== readMapText(link).url) setPin(null);
    setLink(v);
  };

  const save = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Give the place a name.');
    const mt = readMapText(link);
    const url = mt.url ? safeUrl(mt.url) : '';
    const typed = mt.coords ?? pin;
    if (link.trim() && !url && !mt.coords) return setErr('Paste a link starting with https://, or leave it empty.');
    if (busy.current) return;
    busy.current = true;
    let savedId = place?.id ?? '';
    const t2 = await updateTrip(trip.id, (t) => {
      let p = t.places.find((x) => x.id === place?.id);
      if (!p) {
        p = { id: newId('p'), name: '', category: 'sight', areaId: '', url: '', lat: null, lng: null, note: '', tags: '', list: 'Added here', visited: false, areaGuessed: false };
        t.places.push(p);
      }
      p.name = name.trim().slice(0, 120);
      setKind(p, kind);
      p.note = note.trim().slice(0, 300);
      if (p.url !== url && !typed) {
        // A different link without a location: the old pin no longer applies.
        p.lat = null;
        p.lng = null;
      }
      p.url = url;
      if (typed) {
        p.lat = typed.lat;
        p.lng = typed.lng;
      }
      savedId = p.id;
      if (areaId) {
        p.areaId = areaId;
        p.areaGuessed = false;
      } else {
        const m = matchArea(t.areas, { name: p.name, address: '', lat: p.lat, lng: p.lng });
        p.areaId = m.areaId;
        p.areaGuessed = m.guessed;
      }
      placeEdited(t, p.id);
    }).finally(() => { busy.current = false; });
    toast(place ? 'Place saved' : 'Place added');
    onDone();
    // No location in the link: look the place up by name in the background.
    const saved = t2.places.find((x) => x.id === savedId);
    if (saved && saved.lat === null && navigator.onLine) {
      const hit = await findPlace(t2, mt.name || saved.name, mt.address).catch(() => null);
      if (!hit) {
        await offerPins([{ name: saved.name, save: (c) => pinPlace(trip.id, savedId, c) }]);
        return;
      }
      await updateTrip(trip.id, (t) => {
        const p = t.places.find((x) => x.id === savedId);
        if (!p || p.lat !== null) return;
        p.lat = +hit.lat.toFixed(6);
        p.lng = +hit.lng.toFixed(6);
        if (!areaId) {
          const m = matchArea(t.areas, { name: p.name, address: '', lat: p.lat, lng: p.lng });
          p.areaId = m.areaId;
          p.areaGuessed = m.guessed;
        }
      });
      toast(`“${saved.name}” is now on the map`);
    }
  };

  const remove = async () => {
    if (!place) return;
    if (!(await confirmDialog('Delete this place?', <p>“{place.name}” will be removed from this trip.</p>, 'Delete place', true))) return;
    await updateTrip(trip.id, (t) => {
      t.places = t.places.filter((x) => x.id !== place.id);
    });
    onDone();
  };

  return (
    <form class="editor pl-edit" onSubmit={save} noValidate aria-labelledby="pe-h">
      <h2 class="sec" id="pe-h">{place ? 'Edit place' : 'Add a place'}</h2>
      <MapLinkField
        id={`pe-u-${pid}`}
        value={link}
        name={name}
        pin={pin}
        pinned={!!place && place.lat !== null && link === place.url}
        hint="Optional. The name is filled in from it when the share includes it."
        onInput={changeLink}
        onPin={setPin}
      />
      <div class="field">
        <label for={`pe-n-${pid}`}>Name</label>
        <input id={`pe-n-${pid}`} type="text" value={name} onInput={(e) => setName(e.currentTarget.value)} />
      </div>
      <div class="row2">
        <div class="field">
          <label for={`pe-c-${pid}`}>Category</label>
          <select id={`pe-c-${pid}`} value={kind} onChange={(e) => setKindPicked(e.currentTarget.value as PlaceKind)}>
            {KINDS.map((k) => <option key={k} value={k}>{KIND_EMOJI[k]} {KIND_LABEL[k]}</option>)}
          </select>
        </div>
        <div class="field">
          <label for={`pe-a-${pid}`}>Area</label>
          <select id={`pe-a-${pid}`} value={areaId} onChange={(e) => setAreaId(e.currentTarget.value)}>
            <option value="">{place ? 'No area' : 'Work it out'}</option>
            {trip.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
      </div>
      <div class="field">
        <label for={`pe-o-${pid}`}>Note</label>
        <input id={`pe-o-${pid}`} type="text" value={note} onInput={(e) => setNote(e.currentTarget.value)} />
      </div>
      <div class="btnrow sticky-save">
        <p class="err" role="alert" style="flex-basis:100%;margin:0">{err}</p>
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
        {place && <button class="danger" type="button" onClick={remove} style="margin-left:auto">Delete</button>}
      </div>
    </form>
  );
}
