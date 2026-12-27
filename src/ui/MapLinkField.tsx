import type { ComponentChildren } from 'preact';
import { coordsFromText, readMapText } from '../logic/places';
import { LinkPinNote, askForPin, linkWithoutPin, type LatLng } from './pins';

/** The Google Maps box, the same in Places, Shopping and stops: paste a share or link, with the pin's state and buttons below. */
export function MapLinkField({ id, value, name, search, pin, pinned, hint, onInput, onPin, onForget }: {
  id: string;
  value: string;
  /** What the place is called so far, for the pin question. */
  name: string;
  /** What to search Google Maps for when adding the pin, if not the name. */
  search?: string;
  /** A pin added by hand in this form. */
  pin: LatLng | null;
  /** Already on the map, with this same link. */
  pinned: boolean;
  /** Shown when there is nothing to say about a pin. */
  hint: ComponentChildren;
  onInput: (text: string) => void;
  onPin: (c: LatLng | null) => void;
  /** Take the pin off, to look the place up again. */
  onForget?: () => void;
}) {
  const read = readMapText(value);
  const addPin = async () => {
    const called = name.trim() || read.name || 'this place';
    const c = await askForPin(called, search || called);
    if (c) onPin(c);
  };
  return (
    <div class="field">
      <label for={id}>Google Maps share or link</label>
      <textarea id={id} rows={2} placeholder="In Google Maps tap Share, then paste here" value={value} onInput={(e) => onInput(e.currentTarget.value)} />
      {coordsFromText(value) ? (
        <p class="hint">Location found in the link. ✓</p>
      ) : pin ? (
        <p class="hint">📍 Pin added by you. <button type="button" class="link" onClick={() => onPin(null)}>Remove</button></p>
      ) : pinned ? (
        <p class="hint">📍 On the map. <button type="button" class="link" onClick={addPin}>Move the pin</button>{onForget && <> or <button type="button" class="link" onClick={onForget}>look it up again</button></>}</p>
      ) : linkWithoutPin(value) ? (
        !navigator.onLine ? (
          <p class="hint">You’re offline, so it can’t be found on the map now. <button type="button" class="link" onClick={addPin}>Add the pin yourself</button></p>
        ) : read.address ? (
          <p class="hint">No map position in this link, so it will be found by its address: {read.address}. If that fails, you’ll be asked to add the pin.</p>
        ) : (
          <LinkPinNote text={value} onAdd={addPin} />
        )
      ) : (
        <p class="hint">{hint}</p>
      )}
    </div>
  );
}
