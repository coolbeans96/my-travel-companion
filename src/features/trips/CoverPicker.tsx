import { useState } from 'preact/hooks';
import type { Trip } from '../../model/schema';
import { addAttachment, deleteAttachment, isOwnCover, updateTrip } from '../../db/trips';
import { coverStyle, useCoverUrl } from '../../ui/Cover';
import { resizeImage } from '../../ui/image';
import { pickFile } from '../../ui/files';
import { toast } from '../../ui/dialogs';

export function CoverPicker({ trip }: { trip: Trip }) {
  const url = useCoverUrl(trip);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const choose = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    if (!file.type.startsWith('image/')) return setMsg('Choose a photo (JPEG, PNG, HEIC or WebP).');
    setBusy(true);
    setMsg('Saving photo…');
    try {
      const small = await resizeImage(file);
      const att = await addAttachment(trip.id, small, file.name || 'cover.jpg');
      const old = trip.cover;
      await updateTrip(trip.id, (t) => {
        t.cover = att.id;
      });
      if (isOwnCover(old)) await deleteAttachment(old);
      setMsg('');
      toast('Cover photo saved');
    } catch (e) {
      console.error(e);
      setMsg('Couldn’t save that photo. Your phone may be low on storage.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const old = trip.cover;
    await updateTrip(trip.id, (t) => {
      t.cover = '';
    });
    if (isOwnCover(old)) await deleteAttachment(old);
    toast('Cover photo removed');
  };

  const setPos = (p: Trip['coverPosition']) =>
    updateTrip(trip.id, (t) => {
      t.coverPosition = p;
    });

  return (
    <div class="field">
      <span class="lbl" id="cv-l">Cover photo</span>
      <div class="cover-preview" style={coverStyle(url, trip.coverPosition)} aria-hidden="true">
        {!url && <span>No photo: the plain navy header is used</span>}
        {url && <b>{trip.name}</b>}
      </div>
      <div class="btnrow" role="group" aria-labelledby="cv-l">
        <button type="button" class="ghost" onClick={choose} disabled={busy}>{url ? 'Change photo' : 'Choose photo'}</button>
        {trip.cover && <button type="button" class="ghost" onClick={remove} disabled={busy}>Remove</button>}
        {url && (
          <label style="display:flex;gap:8px;align-items:center;margin:0;font-weight:600">
            Show
            <select style="width:auto" value={trip.coverPosition} onChange={(e) => setPos(e.currentTarget.value as Trip['coverPosition'])}>
              <option value="top">Top of photo</option>
              <option value="center">Middle</option>
              <option value="bottom">Bottom of photo</option>
            </select>
          </label>
        )}
      </div>
      <p class="hint" aria-live="polite">{msg ||
          (trip.cover.startsWith('builtin:')
            ? 'This is a drawing included with the app. Choose your own photo to replace it.'
            : 'Stored on this phone only, and shrunk to save space. Included when you export the trip as a zip.')}</p>
    </div>
  );
}
