import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Booking, BookingStatus, Trip } from '../../model/schema';
import { addAttachment, deleteAttachment, updateTrip } from '../../db/trips';
import { ANY_SEAT, BOOKING_KINDS, guessedDeparture, isTravel, seatLabel } from '../../logic/bookings';
import { daysFor, fitShape, isOwnLine, readWhen, shapeOf, whenError, writeLine, type When } from '../../logic/bookingWhen';
import { ChoiceBox } from '../../ui/ChoiceBox';
import { confirmDialog, toast } from '../../ui/dialogs';
import { LinkPinNote, askForPin, type LatLng } from '../../ui/pins';
import { coordsFromText, readMapText } from '../../logic/places';
import { AttachmentStrip, fmtSize, useAttachmentMeta } from './Attachments';
import { DaysField, LineField, WhenFields } from './WhenFields';
import { ShareFile, useActiveShare } from './ShareFile';
import { getLive, unshareFiles } from '../../sync/state';

const MAX_FILE = 25 * 1024 * 1024;

/** Remove a booking that was added but never saved, with any files already attached to it. */
export async function discardNew(trip: Trip, booking: Booking) {
  await updateTrip(trip.id, (t) => {
    t.bookings = t.bookings.filter((b) => b.id !== booking.id);
  });
  await unshareFiles(trip.id, booking.attachmentIds).catch(() => {});
  for (const id of booking.attachmentIds) await deleteAttachment(id);
}

/** `onDirty` hears whether the form holds anything not saved yet. */
export function BookingEditor({ trip, booking, isNew, onDone, onDirty }: { trip: Trip; booking: Booking; isNew: boolean; onDone: () => void; onDirty: (dirty: boolean) => void }) {
  const [opened] = useState({
    kind: booking.kind,
    title: isNew ? '' : booking.title,
    status: booking.status,
    ref: booking.ref,
    details: booking.details,
    seat: booking.seat,
    notes: booking.notes,
    mapQuery: booking.mapQuery,
  });
  const [f, setF] = useState(opened);
  // Dates, times and places, with the form they were filled in for: changing the type and back loses nothing.
  const [start] = useState(() => {
    const shape = shapeOf(booking);
    const w = readWhen(trip, shape, booking);
    const auto = daysFor(trip, shape, w);
    const sameDays = auto.length === booking.dayIds.length && auto.every((d) => booking.dayIds.includes(d));
    return { shape, w, line: isOwnLine(shape, booking, w) ? booking.dateLine : null, days: sameDays ? null : booking.dayIds };
  });
  const [typed, setTyped] = useState({ shape: start.shape, w: start.w });
  const shape = shapeOf({ kind: f.kind, title: f.title });
  const w = fitShape(typed.shape, shape, typed.w);
  /** The owner's own wording and ticked days; null while the app works them out. */
  const [ownLine, setOwnLine] = useState(start.line);
  const [ownDays, setOwnDays] = useState(start.days);
  /** Chosen by hand while this form is open: changing a date leaves them alone. */
  const [picked, setPicked] = useState({ line: false, days: false });
  const autoDays = daysFor(trip, shape, w);
  // A line left empty stays empty until a box is changed.
  const [changed, setChanged] = useState(isNew || booking.dateLine !== '');
  const appLine = changed ? writeLine(shape, w) : '';
  const changeWhen = (next: When, dates = false) => {
    setTyped({ shape, w: next });
    setChanged(true);
    if (!picked.line) setOwnLine(null);
    if (dates && !picked.days) setOwnDays(null);
  };
  // Text in the seat box always shows, also under a type that doesn't need one.
  const seatUsed = useRef(false);
  seatUsed.current ||= !!f.seat.trim();
  const seat = seatLabel(f.kind) || (seatUsed.current ? ANY_SEAT : '');
  const guess = isTravel(f) && !w.t1 ? guessedDeparture(ownLine ?? appLine, f.details, w.t2) : '';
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
  const now = JSON.stringify([f, w, ownLine, ownDays && [...ownDays].sort(), pin]);
  const [first] = useState(now);
  const dirty = now !== first || (isNew && booking.attachmentIds.length > 0);
  useLayoutEffect(() => onDirty(dirty), [dirty]);

  const bind = (k: keyof typeof f) => ({
    id: `${p}-${k}`,
    value: f[k],
    onInput: (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value }),
  });

  const save = async (e: Event) => {
    e.preventDefault();
    if (!f.title.trim()) return setErr('Give the booking a name, e.g. “TP1350 to Lisbon” or “Hotel Baixa”.');
    const wrong = ownLine === null && changed ? whenError(shape, w) : '';
    if (wrong) return setErr(wrong);
    const days = ownDays ?? autoDays;
    await updateTrip(trip.id, (t) => {
      const b = t.bookings.find((x) => x.id === booking.id);
      if (!b) return;
      Object.assign(b, {
        ...f,
        // The seat box may not be on screen: left alone, it keeps what someone else wrote meanwhile.
        seat: f.seat === opened.seat ? b.seat : f.seat,
        kind: f.kind.trim(),
        title: f.title.trim(),
        ref: f.ref.trim(),
        dateLine: ownLine ?? appLine,
        // Keep days in trip order.
        dayIds: t.days.map((d) => d.id).filter((id) => days.includes(id)),
      });
      // Journey fields are left out when empty, or when this isn't a journey.
      const travel = shape === 'journey' || shape === 'hire';
      for (const [k, typed] of [['departs', w.t1], ['from', w.p1], ['arrives', w.t2], ['to', w.p2]] as const) {
        const v = typed.trim();
        if (travel && v) b[k] = v;
        // Other types never fill these in: only a type changed here clears them.
        else if (travel || start.shape === 'journey' || start.shape === 'hire') delete b[k];
      }
      if (pin) b.geo = { ...pin, query: f.mapQuery.trim(), manual: true };
    });
    toast('Booking saved');
    onDone();
  };

  const cancel = async () => {
    if (isNew) await discardNew(trip, booking);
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
        {f.status === 'buy' && <p class="hint">Give it the date you’ll buy it, so it shows on Today that day.</p>}
        <div class="field">
          <label for={`${p}-ref`}>Booking reference or PIN</label>
          <input type="text" autocomplete="off" autocapitalize="characters" spellcheck={false} {...bind('ref')} />
        </div>
        <WhenFields id={`${p}-when`} shape={shape} w={w} onChange={changeWhen} />
        <LineField id={`${p}-dateLine`} kind={f.kind} title={f.title} line={appLine} before={start.line} own={ownLine} onOwn={(v) => { setPicked({ ...picked, line: v !== null }); setOwnLine(v); }} />
        <DaysField id={`${p}-days`} trip={trip} dated={!!(w.d1 || w.d2)} auto={autoDays} own={ownDays} onOwn={(v) => { setPicked({ ...picked, days: v !== null }); setOwnDays(v); }} />
        {seat && <div class="field"><label for={`${p}-seat`}>{seat}</label><input type="text" placeholder={shape === 'journey' && seat.startsWith('Terminal') ? 'e.g. T1, B12, 14A' : undefined} {...bind('seat')} /></div>}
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
        <div class="field">
          <label for={`${p}-details`}>Key details</label>
          <textarea rows={2} placeholder="What you need on the day, e.g. be at the airport by 10:00" {...bind('details')} />
          {guess && <p class="pinwarn">{guess} will show as the {shape === 'hire' ? 'pick-up' : 'departure'} time. Fill in {shape === 'hire' ? 'Pick-up' : 'Departs'} above to change it.</p>}
        </div>
        <div class="field">
          <label for={`${p}-notes`}>Notes</label>
          <textarea rows={2} placeholder="e.g. bags, price, ticket numbers" {...bind('notes')} />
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
      </div>
      <div class="sticky-save">
        <p class="err" role="alert" style="flex-basis:100%;margin:0">{err}</p>
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={cancel}>Cancel</button>
        {!isNew && <button class="danger" type="button" onClick={remove} style="margin-left:auto">Delete</button>}
      </div>
    </form>
  );
}
