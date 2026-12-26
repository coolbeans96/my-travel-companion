import { useState } from 'preact/hooks';
import type { Booking, BookingStatus, Trip } from '../../model/schema';
import { fmtDate } from '../../model/util';
import { addAttachment, deleteAttachment, updateTrip } from '../../db/trips';
import { BOOKING_KINDS, isTravel, ticketTimes } from '../../logic/bookings';
import { ChoiceBox } from '../../ui/ChoiceBox';
import { confirmDialog, toast } from '../../ui/dialogs';
import { LinkPinNote, askForPin, type LatLng } from '../../ui/pins';
import { coordsFromText, readMapText } from '../../logic/places';
import { AttachmentStrip, fmtSize, useAttachmentMeta } from './Attachments';
import { ShareFile, useActiveShare } from './ShareFile';
import { getLive, unshareFiles } from '../../sync/state';

const MAX_FILE = 25 * 1024 * 1024;

export function BookingEditor({ trip, booking, isNew, onDone }: { trip: Trip; booking: Booking; isNew: boolean; onDone: () => void }) {
  const [f, setF] = useState({
    kind: booking.kind,
    title: isNew ? '' : booking.title,
    dateLine: booking.dateLine,
    status: booking.status,
    ref: booking.ref,
    details: booking.details,
    seat: booking.seat,
    notes: booking.notes,
    mapQuery: booking.mapQuery,
    // Journeys: filled from the top line when not typed yet.
    departs: ticketTimes(booking).departs ?? '',
    from: booking.from ?? '',
    arrives: ticketTimes(booking).arrives ?? '',
    to: booking.to ?? '',
  });
  const [days, setDays] = useState(booking.dayIds);
  const [err, setErr] = useState('');
  /** A pin added by hand in this form. */
  const [pin, setPin] = useState<LatLng | null>(null);
  const addPin = async () => {
    const c = await askForPin(f.title.trim() || 'this booking', readMapText(f.mapQuery).name || f.title.trim());
    if (c) setPin(c);
  };
  const [upMsg, setUpMsg] = useState('');
  const files = useAttachmentMeta(booking.attachmentIds);
  const p = 'be-' + booking.id;

  const bind = (k: keyof typeof f) => ({
    id: `${p}-${k}`,
    value: f[k],
    onInput: (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value }),
  });

  const save = async (e: Event) => {
    e.preventDefault();
    if (!f.title.trim()) return setErr('Give the booking a name, e.g. “TP1350 to Lisbon” or “Hotel Baixa”.');
    await updateTrip(trip.id, (t) => {
      const b = t.bookings.find((x) => x.id === booking.id);
      if (!b) return;
      Object.assign(b, {
        ...f,
        kind: f.kind.trim(),
        title: f.title.trim(),
        ref: f.ref.trim(),
        // Keep days in trip order.
        dayIds: t.days.map((d) => d.id).filter((id) => days.includes(id)),
      });
      // Journey fields are left out when empty, or when this isn't a journey.
      const travel = isTravel({ kind: f.kind, title: f.title });
      for (const k of ['departs', 'from', 'arrives', 'to'] as const) {
        const v = f[k].trim();
        if (travel && v) b[k] = v;
        else delete b[k];
      }
      if (pin) b.geo = { ...pin, query: f.mapQuery.trim(), manual: true };
    });
    toast('Booking saved');
    onDone();
  };

  const cancel = async () => {
    if (isNew) {
      await updateTrip(trip.id, (t) => {
        t.bookings = t.bookings.filter((b) => b.id !== booking.id);
      });
      await unshareFiles(trip.id, booking.attachmentIds).catch(() => {});
      for (const id of booking.attachmentIds) await deleteAttachment(id);
    }
    onDone();
  };

  const remove = async () => {
    const ok = await confirmDialog(
      'Delete this booking?',
      <p>“{booking.title}”{booking.attachmentIds.length ? ` and its ${booking.attachmentIds.length} attached ticket file(s)` : ''} will be deleted from this phone.</p>,
      'Delete booking',
      true,
    );
    if (!ok) return;
    await updateTrip(trip.id, (t) => {
      t.bookings = t.bookings.filter((b) => b.id !== booking.id);
    });
    await unshareFiles(trip.id, booking.attachmentIds).catch(() => {});
    for (const id of booking.attachmentIds) await deleteAttachment(id);
    toast('Booking deleted');
    onDone();
  };

  const upload = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const list = [...(input.files ?? [])];
    input.value = '';
    if (!list.length) return;
    const ok = list.filter((x) => (x.type.startsWith('image/') || x.type === 'application/pdf') && x.size <= MAX_FILE);
    if (ok.length < list.length) setUpMsg('Some files were skipped: only photos and PDFs up to 25 MB.');
    else setUpMsg(`Saving ${ok.length} file${ok.length === 1 ? '' : 's'}…`);
    try {
      const added: string[] = [];
      // Tickets are kept at full quality so QR codes stay sharp.
      for (const x of ok) added.push((await addAttachment(trip.id, x, x.name || 'ticket')).id);
      await updateTrip(trip.id, (t) => {
        const b = t.bookings.find((y) => y.id === booking.id);
        if (b) b.attachmentIds.push(...added);
      });
      if (ok.length === list.length) setUpMsg(`Attached ${added.length} file${added.length === 1 ? '' : 's'}.`);
    } catch (er) {
      console.error(er);
      setUpMsg('Couldn’t save that file. Your phone may be low on storage.');
    }
  };

  const detach = async (id: string, name: string) => {
    const everyone = !!getLive(trip.id).files[id];
    const ok = await confirmDialog(
      'Delete this file?',
      <p>“{name}” will be deleted from this phone{everyone ? ' and removed for everyone in your group' : ''}. This can’t be undone.</p>,
      'Delete file',
      true,
    );
    if (!ok) return;
    await updateTrip(trip.id, (t) => {
      const b = t.bookings.find((y) => y.id === booking.id);
      if (b) b.attachmentIds = b.attachmentIds.filter((x) => x !== id);
    });
    await unshareFiles(trip.id, [id]).catch(() => {});
    await deleteAttachment(id);
  };
  const shared = useActiveShare(trip.id);

  return (
    <form class="bk editing editor" id={'bk-' + booking.id} onSubmit={save} noValidate aria-label={`Edit ${booking.title}`}>
      <div class="bk-top"><span>{isNew ? 'New booking' : 'Edit booking'}</span></div>
      <div class="bk-main">
        <div class="field">
          <label for={`${p}-title`}>Name</label>
          <input type="text" placeholder="e.g. TP1350 Lisbon → Porto" {...bind('title')} />
        </div>
        <div class="row2">
          <div class="field">
            <label for={`${p}-kind`}>Type</label>
            <ChoiceBox id={`${p}-kind`} label="Type" options={BOOKING_KINDS} placeholder="Flight, Hotel…" value={f.kind} onChange={(kind) => setF({ ...f, kind })} />
          </div>
          <div class="field">
            <label for={`${p}-status`}>Status</label>
            <select id={`${p}-status`} value={f.status} onChange={(e) => setF({ ...f, status: e.currentTarget.value as BookingStatus })}>
              <option value="booked">Booked</option>
              <option value="todo">To book</option>
              <option value="buy">To buy on the day</option>
            </select>
          </div>
        </div>
        {f.status === 'buy' && <p class="hint">Tick the day you’ll buy it below, so it shows on Today that day.</p>}
        <div class="field">
          <label for={`${p}-ref`}>Booking reference or PIN</label>
          <input type="text" autocomplete="off" autocapitalize="characters" spellcheck={false} {...bind('ref')} />
        </div>
        <div class="field">
          <label for={`${p}-dateLine`}>Date line</label>
          <input type="text" placeholder="e.g. Fri 14 May · Lisbon T1 → Porto" {...bind('dateLine')} />
        </div>
        <div class="field">
          <span class="lbl" id={`${p}-days`}>Shows on these days</span>
          <div class="chips" role="group" aria-labelledby={`${p}-days`}>
            {trip.days.map((d, i) => (
              <label class="chip" key={d.id}>
                <input type="checkbox" checked={days.includes(d.id)} onChange={(e) => setDays(e.currentTarget.checked ? [...days, d.id] : days.filter((x) => x !== d.id))} />
                Day {i + 1} <small>{fmtDate(d.date, { day: 'numeric', month: 'short' })}</small>
              </label>
            ))}
          </div>
          <p class="hint">Leave all unticked for whole-trip items like insurance.</p>
        </div>
        {isTravel({ kind: f.kind, title: f.title }) && (
          <div class="field journey">
            <span class="lbl">Departure and arrival</span>
            <div class="jrow">
              <label for={`${p}-departs`}>Departs</label>
              <input type="time" {...bind('departs')} />
              <input type="text" placeholder="From, e.g. Lisbon T1" aria-label="Departs from" {...bind('from')} />
            </div>
            <div class="jrow">
              <label for={`${p}-arrives`}>Arrives</label>
              <input type="time" {...bind('arrives')} />
              <input type="text" placeholder="To, e.g. Porto" aria-label="Arrives at" {...bind('to')} />
            </div>
            <p class="hint">Local times. They show large on the day, among your stops.</p>
          </div>
        )}
        <div class="field"><label for={`${p}-details`}>Times and details</label><textarea rows={2} {...bind('details')} /></div>
        <div class="field"><label for={`${p}-seat`}>Seat, room or terminal</label><input type="text" {...bind('seat')} /></div>
        <div class="field"><label for={`${p}-notes`}>Notes</label><textarea rows={2} {...bind('notes')} /></div>
        <div class="field">
          <label for={`${p}-mapQuery`}>Google Maps search or link</label>
          <input type="text" placeholder="e.g. Lisbon Airport Terminal 1" {...bind('mapQuery')} />
          {pin ? (
            <p class="hint">📍 Pin added by you. <button type="button" class="link" onClick={() => setPin(null)}>Remove</button></p>
          ) : booking.geo?.manual && !coordsFromText(f.mapQuery) ? (
            <p class="hint">📍 Pinned by you. <button type="button" class="link" onClick={addPin}>Move the pin</button></p>
          ) : (
            <LinkPinNote text={f.mapQuery} onAdd={addPin} />
          )}
        </div>
      </div>
      <div class="bk-stub">
        <div class="field">
          <label for={`${p}-file`}>Tickets and QR codes</label>
          <input id={`${p}-file`} type="file" accept="image/*,application/pdf" multiple onChange={upload} />
          <p class="hint" aria-live="polite">{upMsg || 'Photos, screenshots or PDFs. Kept at full quality so QR codes scan.'}</p>
          {shared && shared.role !== 'viewer' && (
            <p class="hint">Files stay on this phone unless you tick “Share with the group”. Shared files are locked so only people on this trip can open them. Up to 5 MB each; big photos are shrunk.</p>
          )}
          {files && files.length > 0 && (
            <>
              <AttachmentStrip ids={booking.attachmentIds} caption={f.title || booking.title} tripId={trip.id} />
              <ul class="filelist">
                {files.map((a) => (
                  <li key={a.id}>
                    <span class="file-info">
                      <span>{a.name} <small>{fmtSize(a.size)}</small></span>
                      <ShareFile tripId={trip.id} a={a} />
                    </span>
                    <button type="button" class="x" aria-label={`Remove ${a.name}`} onClick={() => detach(a.id, a.name)}>×</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <p class="err" role="alert">{err}</p>
        <div class="btnrow">
          <button class="primary" type="submit">Save</button>
          <button class="ghost" type="button" onClick={cancel}>Cancel</button>
          {!isNew && <button class="danger" type="button" onClick={remove} style="margin-left:auto">Delete</button>}
        </div>
      </div>
    </form>
  );
}
