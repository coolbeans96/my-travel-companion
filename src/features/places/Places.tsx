import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Place, PlaceCategory, Trip } from '../../model/schema';
import { newId, safeUrl } from '../../model/util';
import { updateTrip } from '../../db/trips';
import { CATEGORY_LABEL, areaName, placeUrl, todayIndex } from '../../logic/itinerary';
import { PlacesFileError, daysForArea, matchArea, readMapText } from '../../logic/places';
import { placeEdited } from '../../logic/shopping';
import { findPlace } from '../../ui/findPlace';
import { AddPinButton, offerPins, type LatLng } from '../../ui/pins';
import { MapLinkField } from '../../ui/MapLinkField';
import { useFormPage } from '../../ui/useFormPage';
import { confirmDialog, toast } from '../../ui/dialogs';
import { pickFile } from '../../ui/files';
import { TripMap } from '../../ui/map/TripMap';
import { directionsTo, type MapPoint } from '../../ui/map/types';
import { tripHref } from '../../router';
import { importPlaces } from './importPlaces';
import { AreasPanel } from './AreasPanel';

export const CAT_COLOR: Record<PlaceCategory, string> = { food: '#d9480f', sight: '#2f6db0', shop: '#7b2cbf', stay: '#2b8a3e' };
export const CAT_EMOJI: Record<PlaceCategory, string> = { food: '🍜', sight: '📸', shop: '🛍️', stay: '🏨' };
const CATS = Object.keys(CATEGORY_LABEL) as PlaceCategory[];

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
    subtitle: [CATEGORY_LABEL[p.category], areaName(trip, p.areaId), p.note].filter(Boolean).join(' · '),
    badge: CAT_EMOJI[p.category],
    color: CAT_COLOR[p.category],
    dim: dim || p.visited,
    links: [
      { label: 'Directions', href: directionsTo(p.lat, p.lng) },
      { label: 'Google Maps', href: placeUrl(trip, p) },
    ],
  };
}

/** `sub` is the id of the place being edited, or 'new'. The form has its own address: see useFormPage. */
export function Places({ trip, sub = '' }: { trip: Trip; sub?: string }) {
  const [cat, setCat] = useState<PlaceCategory | 'all'>('all');
  const [area, setArea] = useState<string>('');
  const [todo, setTodo] = useState(false);
  const [q, setQ] = useState('');
  const [showMap, setShowMap] = useState(() => localStorage.getItem('tc.plmap') === 'on');
  // Folded categories, and folded areas within them (see areaKey). Remembered on this device.
  const [closed, setClosed] = useState(() => readFolded('tc.plclosed'));
  const [closedAreas, setClosedAreas] = useState(() => readFolded('tc.plareas'));
  // While searching or filtering everything with a match starts open, and folding is not remembered.
  const [closedNow, setClosedNow] = useState<string[]>([]);
  const filtering = cat !== 'all' || !!area || todo || !!q.trim();
  useEffect(() => setClosedNow([]), [cat, area, todo, q]);
  const areaKey = (c: PlaceCategory, areaId: string) => `${trip.id}/${c}/${areaId}`;
  const catOpen = (c: string) => !(filtering ? closedNow : closed).includes(c);
  const areaOpen = (key: string) => !(filtering ? closedNow : closedAreas).includes(key);
  const flipMap = () => {
    localStorage.setItem('tc.plmap', showMap ? 'off' : 'on');
    setShowMap(!showMap);
  };
  const folded = (was: string[], names: string[], open: boolean) =>
    open ? was.filter((x) => !names.includes(x)) : [...new Set([...was, ...names])];
  const setOpen = (cs: string[], open: boolean) => {
    if (cs.every((c) => catOpen(c) === open)) return;
    if (filtering) return setClosedNow((was) => folded(was, cs, open));
    const next = folded(closed, cs, open);
    setClosed(next);
    localStorage.setItem('tc.plclosed', JSON.stringify(next));
  };
  const setAreasOpen = (keys: string[], open: boolean) => {
    if (filtering) return setClosedNow((was) => folded(was, keys, open));
    const next = folded(closedAreas, keys, open);
    setClosedAreas(next);
    localStorage.setItem('tc.plareas', JSON.stringify(next));
  };
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // The place as it was when the form opened: it stays open if someone else deletes it meanwhile.
  const held = useRef<Place | null>(null);
  if (held.current?.id !== sub) held.current = trip.places.find((p) => p.id === sub) ?? null;
  const editing = sub === 'new' ? 'new' : held.current;
  const page = useFormPage({ open: editing ? sub : '', home: tripHref(trip.id, 'places'), what: 'this place' });
  const edit = (id: string) => page.enter(tripHref(trip.id, 'places', id));
  const [howOpen] = useState(() => !trip.places.length);
  const ti = todayIndex(trip);
  const todayAreas = ti >= 0 ? trip.days[ti].areaIds : [];

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return trip.places.filter(
      (p) =>
        (cat === 'all' || p.category === cat) &&
        (!area || (area === '__none' ? !p.areaId : area === '__today' ? todayAreas.includes(p.areaId) : p.areaId === area)) &&
        (!todo || !p.visited) &&
        (!s || `${p.name} ${p.note} ${p.tags} ${p.list}`.toLowerCase().includes(s)),
    );
  }, [trip.places, cat, area, todo, q, todayAreas.join()]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: trip.places.length };
    for (const p of trip.places) c[p.category] = (c[p.category] ?? 0) + 1;
    return c;
  }, [trip.places]);

  const points = useMemo(() => shown.map((p) => placePoint(trip, p)).filter((x): x is MapPoint => !!x), [shown, trip]);

  const doImport = async () => {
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

  // Group: category → area, areas in trip order.
  const groups = CATS.map((c) => {
    const inCat = shown.filter((p) => p.category === c);
    const byArea = new Map<string, Place[]>();
    for (const p of inCat) byArea.set(p.areaId, [...(byArea.get(p.areaId) ?? []), p]);
    const order = [...trip.areas.map((a) => a.id), ''];
    return {
      c,
      areas: [...byArea.entries()]
        .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
        .map(([id, ps]) => [id, ps.sort((x, y) => Number(x.visited) - Number(y.visited) || x.name.localeCompare(y.name))] as const),
    };
  }).filter((g) => g.areas.length);
  const anyOpen = groups.some((g) => catOpen(g.c) && g.areas.some(([id]) => areaOpen(areaKey(g.c, id))));
  const foldAll = () => {
    if (!anyOpen) setOpen(groups.map((g) => g.c), true);
    setAreasOpen(groups.flatMap((g) => g.areas.map(([id]) => areaKey(g.c, id))), !anyOpen);
  };

  return (
    <section aria-labelledby="pl-h">
      <div class="dayhead">
        <div>
          <h2 class="sec" id="pl-h" style="margin:0">Places</h2>
          <p class="bsub">Your saved Google Maps places, sorted by area. Each day shows the ones nearby.</p>
        </div>
        <div class="btnrow">
          <button type="button" class="ghost" onClick={() => edit('new')}>Add place</button>
          <button type="button" class="primary" onClick={doImport} disabled={busy}>{busy ? 'Importing…' : 'Import'}</button>
        </div>
      </div>
      {msg && <p class="imp-msg" role="status">{msg} <button type="button" class="link" onClick={() => setMsg('')}>Dismiss</button></p>}

      <details class="howto" open={howOpen}>
        <summary>How to get your places out of Google Maps</summary>
        <ul>
          <li><b>Saved lists</b> (Want to go, Favourites, your own lists): go to <a href="https://takeout.google.com" target="_blank" rel="noopener">Google Takeout</a>, choose only <b>Saved</b>, and export. Each list arrives as a CSV file. Import the ones for this trip.</li>
          <li><b>Starred places</b>: in Takeout choose <b>Maps (your places)</b>; import <i>Saved Places.json</i>.</li>
          <li><b>A My Maps map</b>: open it on a computer, menu ⋮ → <b>Export to KML/KMZ</b>. Each layer becomes a list.</li>
        </ul>
        <p class="hint">Files are read on this phone. Places already in the trip are skipped, so importing again is safe. CSV lists often lack exact locations: those places are listed but can’t be placed on the map.</p>
      </details>


      {trip.places.length > 0 && (
        <>
          <div class="chips pl-cats" role="group" aria-label="Category">
            <button type="button" class="chip" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>All <small>{counts.all}</small></button>
            {CATS.map((c) => (
              <button type="button" key={c} class="chip" aria-pressed={cat === c} onClick={() => setCat(c)} disabled={!counts[c]}>
                <span aria-hidden="true">{CAT_EMOJI[c]}</span> {CATEGORY_LABEL[c]} <small>{counts[c] ?? 0}</small>
              </button>
            ))}
          </div>
          <div class="pl-filters">
            <label class="sr-only" for="pl-area">Area</label>
            <select id="pl-area" value={area} onChange={(e) => setArea(e.currentTarget.value)}>
              <option value="">Everywhere</option>
              {ti >= 0 && <option value="__today">Near today (Day {ti + 1})</option>}
              {trip.areas.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
              <option value="__none">No area</option>
            </select>
            <label class="sr-only" for="pl-q">Search places</label>
            <input id="pl-q" type="search" placeholder="Search" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
            <label class="chip">
              <input type="checkbox" checked={todo} onChange={(e) => setTodo(e.currentTarget.checked)} /> Not visited
            </label>
            <button type="button" class="btn" aria-expanded={showMap} onClick={flipMap}>{showMap ? 'Hide map' : 'Show map'}</button>
          </div>

          {showMap && (
            <>
              <TripMap
                points={points}
                label="Map of your places"
                height={420}
                empty={shown.length ? 'None of these places has a location yet. KML and Saved Places.json imports include them.' : undefined}
              />
              {points.length > 0 && (
                <p class="mapkey">
                  {CATS.filter((c) => counts[c]).map((c) => (
                    <span key={c}><i style={{ background: CAT_COLOR[c] }} />{CATEGORY_LABEL[c]}</span>
                  ))}
                  {shown.length > points.length && <span>{shown.length - points.length} not on the map (no location)</span>}
                </p>
              )}
            </>
          )}

          {!shown.length && <p class="placeholder">Nothing matches. Try Everywhere or another category.</p>}
          {groups.length > 0 && (
            <div class="pl-foldall"><button type="button" class="btn" onClick={foldAll}>{anyOpen ? 'Fold all' : 'Open all'}</button></div>
          )}
          {groups.map((g) => (
              <details key={g.c} class="pl-group" open={catOpen(g.c)} onToggle={(e) => setOpen([g.c], e.currentTarget.open)}>
                <summary class="pl-cat">
                  <span aria-hidden="true">{CAT_EMOJI[g.c]}</span> {CATEGORY_LABEL[g.c]}
                  <small>{g.areas.reduce((n, [, ps]) => n + ps.length, 0)}</small>
                </summary>
                {g.areas.map(([aid, ps]) => {
                  const key = areaKey(g.c, aid);
                  const open = areaOpen(key);
                  return (
                  <div key={aid || 'none'} class="pl-area">
                    <h4>
                      <button type="button" class="pl-fold" aria-expanded={open} onClick={() => setAreasOpen([key], !open)}>
                        <span class="mark" aria-hidden="true">{open ? '▾' : '▸'}</span>
                        {aid ? areaName(trip, aid) : 'No area yet'} <small>{ps.length}</small>
                      </button>
                      <DayLinks trip={trip} areaId={aid} />
                    </h4>
                    <ul class="pl-list" hidden={!open}>
                      {ps.map((p) => <PlaceRow key={p.id} trip={trip} p={p} today={todayAreas.includes(p.areaId)} onEdit={() => edit(p.id)} />)}
                    </ul>
                  </div>
                  );
                })}
              </details>
            ))}
        </>
      )}

      <AreasPanel trip={trip} />
    </section>
  );
}

function DayLinks({ trip, areaId }: { trip: Trip; areaId: string }) {
  const days = daysForArea(trip, areaId);
  if (!days.length) return null;
  return (
    <span class="pl-days">
      {days.map((n) => (
        <a key={n} href={tripHref(trip.id, 'itinerary', String(n))}>Day {n}</a>
      ))}
    </span>
  );
}

/** A long note shows as one line; tapping it shows the rest. */
function PlaceNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (text.length <= 40) return <small>{text}</small>;
  return (
    <button type="button" class={`pl-note${open ? ' open' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>{text}</button>
  );
}

function PlaceRow({ trip, p, today, onEdit }: { trip: Trip; p: Place; today: boolean; onEdit: () => void }) {
  const toggle = (v: boolean) =>
    updateTrip(trip.id, (t) => {
      const x = t.places.find((y) => y.id === p.id);
      if (x) x.visited = v;
    });
  return (
    <li class={`pl-row${p.visited ? ' done' : ''}`}>
      <label class="hit"><input type="checkbox" checked={p.visited} onChange={(e) => toggle(e.currentTarget.checked)} aria-label={`Visited ${p.name}`} /></label>
      <div class="pl-main">
        <a href={placeUrl(trip, p)} target="_blank" rel="noopener">{p.name}</a>
        {today && <span class="pl-near">Near today</span>}
        {p.note && <PlaceNote text={p.note} />}
        <small class="pl-meta">
          {p.list && <span>{p.list}</span>}
          {p.areaGuessed && <span>area guessed</span>}
        </small>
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
  const [category, setCategory] = useState<PlaceCategory>(place?.category ?? 'food');
  const [areaId, setAreaId] = useState(place?.areaId ?? '');
  const [note, setNote] = useState(place?.note ?? '');
  const [link, setLink] = useState(place?.url ?? '');
  const [err, setErr] = useState('');
  /** A pin added by hand in this form. */
  const [pin, setPin] = useState<LatLng | null>(null);
  /** Set while saving, so a second tap can't add the place twice. */
  const busy = useRef(false);
  const now = JSON.stringify([name, category, areaId, note, link, pin]);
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
        p = { id: newId('p'), name: '', category, areaId: '', url: '', lat: null, lng: null, note: '', tags: '', list: 'Added here', visited: false, areaGuessed: false };
        t.places.push(p);
      }
      p.name = name.trim().slice(0, 120);
      p.category = category;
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
          <select id={`pe-c-${pid}`} value={category} onChange={(e) => setCategory(e.currentTarget.value as PlaceCategory)}>
            {CATS.map((c) => <option key={c} value={c}>{CAT_EMOJI[c]} {CATEGORY_LABEL[c]}</option>)}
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
