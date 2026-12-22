import { useState } from 'preact/hooks';
import type { Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { coordsFromText, daysForArea, rematchAreas, renameArea } from '../../logic/places';
import { geocode } from '../../ui/geocode';
import { confirmDialog, promptText, toast } from '../../ui/dialogs';

const RADII = [0.5, 1, 2, 3, 5, 10, 20, 40];

/**
 * Areas are how places get attached to days. Each one needs a location and a
 * radius so imported places can be matched to it by distance.
 */
export function AreasPanel({ trip }: { trip: Trip }) {
  const [busy, setBusy] = useState('');
  const [paste, setPaste] = useState<Record<string, string>>({});
  const missing = trip.areas.filter((a) => a.lat === undefined);
  // Opened at first when something needs doing; after that it's the user's to open or close.
  const [startOpen] = useState(() => missing.length > 0 && trip.places.length > 0);

  const findOne = async (id: string, name: string) => {
    const hit = await geocode(name.split(':').reverse().join(', '));
    if (!hit) return false;
    await updateTrip(trip.id, (t) => {
      const a = t.areas.find((x) => x.id === id);
      if (a) {
        a.lat = +hit.lat.toFixed(5);
        a.lng = +hit.lng.toFixed(5);
        a.radiusKm ??= 3;
      }
    });
    return true;
  };

  const findMissing = async () => {
    let ok = 0;
    for (const [i, a] of missing.entries()) {
      setBusy(`Looking up ${a.name} (${i + 1} of ${missing.length})…`);
      try {
        if (await findOne(a.id, a.name)) ok++;
      } catch {
        setBusy('');
        return toast('Couldn’t reach OpenStreetMap. Check your connection.');
      }
    }
    setBusy('');
    toast(`Found ${ok} of ${missing.length}${ok < missing.length ? ': paste a Google Maps link for the rest' : ''}`);
  };

  const setRadius = (id: string, r: number) =>
    updateTrip(trip.id, (t) => {
      const a = t.areas.find((x) => x.id === id);
      if (a) a.radiusKm = r;
    });

  const usePasted = async (id: string) => {
    const c = coordsFromText(paste[id] ?? '');
    if (!c) return toast('No location in that text. Paste a full Google Maps link or “lat, lng”.');
    await updateTrip(trip.id, (t) => {
      const a = t.areas.find((x) => x.id === id);
      if (a) {
        a.lat = +c.lat.toFixed(5);
        a.lng = +c.lng.toFixed(5);
        a.radiusKm ??= 3;
      }
    });
    setPaste({ ...paste, [id]: '' });
  };

  const rename = async (id: string, old: string) => {
    const name = (await promptText('Rename area', 'Name', old))?.trim();
    if (!name || name === old) return;
    const into = trip.areas.find((x) => x.id !== id && x.name.trim().toLowerCase() === name.toLowerCase());
    if (into && !(await confirmDialog(`Merge into “${into.name}”?`, <p>There’s already an area called “{into.name}”. “{old}” will be merged into it: its days, places and shopping move there.</p>, 'Merge'))) return;
    let r = '';
    await updateTrip(trip.id, (t) => {
      r = renameArea(t, id, name);
    });
    toast(r === 'merged' ? `Merged into ${into?.name}` : 'Area renamed');
  };

  const rematch = async () => {
    let n = 0;
    await updateTrip(trip.id, (t) => {
      n = rematchAreas(t);
    });
    toast(n ? `${n} place${n === 1 ? '' : 's'} moved to a better area` : 'Every place is already in its best area');
  };

  if (!trip.areas.length) {
    return (
      <details class="howto areas">
        <summary>Areas</summary>
        <p class="hint">Areas (like “Tokyo: Shibuya”, or just “Nara” for a small town) link places to days. Add them when you edit a day, under “Areas you’ll be in”.</p>
      </details>
    );
  }

  return (
    <details class="howto areas" open={startOpen}>
      <summary>Areas ({trip.areas.length}){missing.length > 0 && ` · ${missing.length} without a location`}</summary>
      <p class="hint">
        Keep areas broad: one per ward in a big city (“Tokyo: Shibuya”), one per town elsewhere (“Nara”). To merge two areas, rename one to the
        other’s name. A place joins an area when it’s inside the area’s circle; the smallest circle wins.
      </p>
      {missing.length > 0 && (
        <div class="btnrow">
          <button type="button" class="btn" onClick={findMissing} disabled={!!busy}>Find {missing.length} missing location{missing.length === 1 ? '' : 's'}</button>
        </div>
      )}
      {busy && <p class="hint" role="status">{busy}</p>}
      <ul class="area-list">
        {trip.areas.map((a) => {
          const days = daysForArea(trip, a.id);
          const n = trip.places.filter((p) => p.areaId === a.id).length;
          return (
            <li key={a.id}>
              <div class="area-top">
                <b>{a.name}</b>
                <small>{days.length ? `Day ${days.join(', ')}` : 'no days'} · {n} place{n === 1 ? '' : 's'}</small>
                <button type="button" class="link" onClick={() => rename(a.id, a.name)} aria-label={`Rename or merge ${a.name}`}>Rename</button>
              </div>
              {a.lat !== undefined ? (
                <div class="area-row">
                  <span class="ok">📍 Located</span>
                  <label class="sr-only" for={`ar-${a.id}`}>Radius for {a.name}</label>
                  <select id={`ar-${a.id}`} value={String(a.radiusKm ?? 3)} onChange={(e) => setRadius(a.id, +e.currentTarget.value)}>
                    {[...new Set([...RADII, a.radiusKm ?? 3])].sort((x, y) => x - y).map((r) => <option key={r} value={r}>within {r} km</option>)}
                  </select>
                </div>
              ) : (
                <div class="area-row">
                  <button type="button" class="btn" disabled={!!busy} onClick={async () => {
                    setBusy(`Looking up ${a.name}…`);
                    try {
                      if (!(await findOne(a.id, a.name))) toast(`OpenStreetMap doesn’t know “${a.name}”. Paste a link instead.`);
                    } catch {
                      toast('Couldn’t reach OpenStreetMap.');
                    }
                    setBusy('');
                  }}>Find</button>
                  <input
                    type="text"
                    aria-label={`Google Maps link or coordinates for ${a.name}`}
                    placeholder="or paste a Google Maps link"
                    value={paste[a.id] ?? ''}
                    onInput={(e) => setPaste({ ...paste, [a.id]: e.currentTarget.value })}
                  />
                  {paste[a.id]?.trim() && <button type="button" class="btn" onClick={() => usePasted(a.id)}>Use</button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {trip.places.length > 0 && (
        <div class="btnrow">
          <button type="button" class="btn" onClick={rematch}>Match places to areas again</button>
        </div>
      )}
    </details>
  );
}
