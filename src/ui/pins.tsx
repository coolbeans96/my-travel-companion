/*
 * When a place can't be put on the map by itself: a warning while typing,
 * a prompt after a lookup fails, and the dialog for adding the pin by hand.
 *
 * Why it happens: short share links (maps.app.goo.gl) and Google search links
 * hold no map position, so the app can only look the name up on
 * OpenStreetMap, which doesn't know many small shops and restaurants.
 */
import { useState } from 'preact/hooks';
import { coordsFromText, readMapText } from '../logic/places';
import { ask } from './dialogs';

export interface LatLng { lat: number; lng: number }

const googleSearch = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

/** A pasted link that can't pin anything by itself. */
export function linkWithoutPin(text: string): { short: boolean } | null {
  const m = readMapText(text);
  if (!m.url || m.coords) return null;
  return { short: m.short };
}

/** Under a map link field: warns when the link has no map position in it. */
export function LinkPinNote({ text, pinned, onAdd }: { text: string; pinned?: boolean; onAdd?: () => void }) {
  const bad = linkWithoutPin(text);
  if (!bad || pinned) return null;
  return (
    <p class="pinwarn" role="note">
      <b>⚠️ This link won’t put a pin on the map.</b>{' '}
      {bad.short ? 'Short share links have no map position in them' : 'It has no map position in it'}, so the app will try to
      find the place by its name, which often fails for small shops and restaurants.{' '}
      {onAdd ? (
        <button type="button" class="link" onClick={onAdd}>Add the pin yourself</button>
      ) : (
        'If it isn’t found, you’ll be asked to add the pin.'
      )}
    </p>
  );
}

/** A highlighted button on something that has no pin yet. */
export function AddPinButton({ name, onPin, label = '📍 Add pin' }: { name: string; onPin: (c: LatLng) => void | Promise<void>; label?: string }) {
  return (
    <button
      type="button"
      class="btn addpin"
      aria-label={`Add a map pin for ${name}`}
      onClick={async () => {
        const c = await askForPin(name);
        if (c) await onPin(c);
      }}
    >
      {label}
    </button>
  );
}

function PinBody({ name, search, holder, error }: { name: string; search: string; holder: { value: string }; error: string }) {
  const [v, setV] = useState(holder.value);
  const c = coordsFromText(v);
  return (
    <div class="pinask">
      <ol>
        <li>
          Open <a href={googleSearch(search)} target="_blank" rel="noopener">“{name}” in Google Maps</a>.
        </li>
        <li>Press and hold on the exact spot until a red pin drops.</li>
        <li>Copy the two numbers it shows, like <b>38.7139, -9.1394</b>, and paste them here.</li>
      </ol>
      <div class="field">
        <label for="pin-input">Map position</label>
        <input
          id="pin-input"
          type="text"
          inputMode="text"
          autoComplete="off"
          placeholder="38.7139, -9.1394"
          value={v}
          onInput={(e) => {
            holder.value = e.currentTarget.value;
            setV(holder.value);
          }}
        />
      </div>
      {c ? (
        <p class="hint">✓ Map position found.</p>
      ) : error ? (
        <p class="pinwarn" role="alert">{error}</p>
      ) : (
        <p class="hint">A full Google Maps link from a web browser’s address bar (one with @ and two numbers) works too.</p>
      )}
    </div>
  );
}

/** Ask for a place's position by hand. Resolves null if put off. */
export async function askForPin(name: string, search = name): Promise<LatLng | null> {
  const holder = { value: '' };
  let error = '';
  for (;;) {
    const r = await ask(`Add a pin for ${name}`, <PinBody name={name} search={search} holder={holder} error={error} />, [
      { label: 'Later', value: null, kind: 'ghost' },
      { label: 'Add pin', value: 'add' as const, kind: 'primary' },
    ]);
    if (r !== 'add') return null;
    const c = coordsFromText(holder.value);
    if (c) return { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) };
    error = !holder.value.trim()
      ? 'Paste the two numbers first.'
      : readMapText(holder.value).url
        ? 'That link has no map position in it either. Drop a pin as above and copy its numbers.'
        : 'That isn’t a map position. It should be two numbers, like 38.7139, -9.1394.';
  }
}

export interface MissingPin {
  name: string;
  /** What to search Google Maps for (defaults to the name). */
  search?: string;
  save: (c: LatLng) => Promise<void>;
}

/**
 * After a lookup by name failed: say which ones, and offer to add the pins
 * one by one. Resolves how many were added.
 */
export async function offerPins(missing: MissingPin[]): Promise<number> {
  if (!missing.length) return 0;
  const one = missing.length === 1;
  const go = await ask(
    one ? `“${missing[0].name}” isn’t on the map` : `${missing.length} places aren’t on the map`,
    <>
      <p>
        {one ? 'It couldn’t be found' : 'These couldn’t be found'} by name on OpenStreetMap, the free map the app uses. It doesn’t
        know many small shops and restaurants.
      </p>
      {!one && <ul class="pinlist">{missing.map((m, i) => <li key={i}>{m.name}</li>)}</ul>}
      <p class="hint">Add the {one ? 'pin' : 'pins'} so {one ? 'it shows' : 'they show'} on the maps and travel times can be worked out. It takes about a minute{one ? '' : ' each'}.</p>
    </>,
    [
      { label: 'Later', value: false, kind: 'ghost' },
      { label: one ? 'Add the pin' : 'Add the pins', value: true, kind: 'primary' },
    ],
  );
  if (!go) return 0;
  let added = 0;
  for (const m of missing) {
    const c = await askForPin(m.name, m.search ?? m.name);
    if (!c) break; // "Later" stops the run; the rest keep their Add pin buttons.
    await m.save(c);
    added++;
  }
  return added;
}
