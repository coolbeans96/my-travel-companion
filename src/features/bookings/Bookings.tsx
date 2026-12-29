import { PageHead } from '../../ui/PageHead';
import { useRef, useState } from 'preact/hooks';
import type { Booking, BookingStatus, Trip } from '../../model/schema';
import { newId } from '../../model/util';
import { updateTrip } from '../../db/trips';
import { bookingSummary, finishedBookings, hasHandOrder, kindIcon, lacksRef, listBookings, missingRefs, moveBooking, pinBooking, type BookingSort } from '../../logic/bookings';
import { mapUrl } from '../../logic/itinerary';
import { toast } from '../../ui/dialogs';
import { Fold } from '../../ui/Fold';
import { Linked } from '../../ui/Linked';
import { AttachmentStrip, useAttachmentMeta } from './Attachments';
import { tripHref } from '../../router';
import { useFormPage } from '../../ui/useFormPage';
import { BookingEditor, discardNew } from './BookingEditor';
import { StatusTag } from './StatusTag';
import { dismissedRefs, setDismissedRefs } from './noRef';

const SORT = 'tc.bksort';
const SORT_LABEL: Record<BookingSort, string> = { date: 'Date', type: 'Type', mine: 'My order' };

/**
 * `sub` is the id of the booking being edited. Editing has its own address, so the
 * phone's Back button closes the form, and Save or Cancel go back to wherever it was opened from.
 */
export function Bookings({ trip, sub = '' }: { trip: Trip; sub?: string }) {
  /** A booking just added and not saved yet. Cleared the moment it is saved, so it can never be taken away after that. */
  const fresh = useRef<string | null>(null);
  const adding = useRef(false);
  const form = trip.bookings.find((b) => b.id === sub);
  const page = useFormPage({
    open: form?.id ?? '',
    home: tripHref(trip.id, 'bookings'),
    what: 'this booking',
    // Take away a new booking never saved.
    discard: () => {
      if (form && fresh.current === form.id) discardNew(trip, form);
      fresh.current = null;
    },
  });
  const edit = (id: string) => page.enter(tripHref(trip.id, 'bookings', id));
  const close = () => {
    fresh.current = null;
    page.close();
  };
  const [filter, setFilter] = useState<'all' | 'noref' | BookingStatus>('all');
  // Remembered on this phone. Until one is picked, a list rearranged by hand stays that way.
  const [picked, setPicked] = useState(() => localStorage.getItem(SORT) as BookingSort | null);
  const sorts: BookingSort[] = hasHandOrder(trip) ? ['date', 'type', 'mine'] : ['date', 'type'];
  const sort = sorts.find((s) => s === picked) ?? sorts[sorts.length === 3 ? 2 : 0];
  const pickSort = (s: BookingSort) => {
    setPicked(s);
    try { localStorage.setItem(SORT, s); } catch { /* fine */ }
  };
  const [dismissed, setDismissed] = useState(() => dismissedRefs(trip.id));
  const dismiss = (ids: string[]) => {
    setDismissedRefs(trip.id, ids);
    setDismissed(ids);
  };
  // Compact: one line per booking, tap one to open it. Remembered on this phone.
  const [compact, setCompact] = useState(() => localStorage.getItem('tc.compactBookings') === 'on');
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  const toggleCompact = () => {
    setCompact(!compact);
    setUnfolded(new Set());
    try { localStorage.setItem('tc.compactBookings', compact ? 'off' : 'on'); } catch { /* fine */ }
  };
  // Rearrange: a plain list with pin and up/down buttons.
  const [arranging, setArranging] = useState(false);
  const toggleOne = (id: string) => {
    const next = new Set(unfolded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setUnfolded(next);
  };
  const sum = bookingSummary(trip);
  const noRef = missingRefs(trip, dismissed);
  // Once none are left, the whole list is back.
  const show = filter === 'noref' && !noRef.length ? 'all' : filter;
  const list = listBookings(trip, arranging ? 'mine' : sort).filter((b) => show === 'all' || (show === 'noref' ? noRef.includes(b) : b.status === show));

  // During the trip, finished ones fold away, but not the ones asked for.
  const over = new Set(finishedBookings(trip).map((b) => b.id));
  const earlier = show === 'noref' ? [] : list.filter((b) => over.has(b.id));
  const card = (b: Booking) => (
    <BookingCard
      key={b.id}
      trip={trip}
      b={b}
      onEdit={() => edit(b.id)}
      folded={compact && !unfolded.has(b.id)}
      onToggle={compact ? () => toggleOne(b.id) : undefined}
    />
  );

  const add = async () => {
    if (adding.current) return;
    adding.current = true;
    const id = newId('b');
    await updateTrip(trip.id, (t) => {
      t.bookings.push({
        id, kind: '', title: 'New booking', dateLine: '', dayIds: [], status: 'todo',
        ref: '', details: '', seat: '', notes: '', mapQuery: '', attachmentIds: [], geo: null,
      });
    });
    setFilter('all');
    adding.current = false;
    fresh.current = id;
    edit(id);
  };

  if (form)
    return (
      <BookingEditor
        key={form.id}
        trip={trip}
        booking={form}
        isNew={fresh.current === form.id}
        onDone={close}
        onDirty={page.onDirty}
      />
    );

  const only = (s: 'all' | BookingStatus, n: number, label: string, name: string) => (
    <button type="button" class={s} aria-pressed={show === s} aria-label={name} onClick={() => setFilter(show === s ? 'all' : s)}>
      <b>{n}</b> {label}
    </button>
  );

  return (
    <section aria-labelledby="bk-h">
      <PageHead
        tab="bookings"
        id="bk-h"
        title="Bookings"
        fact={!trip.bookings.length ? 'Nothing added yet' : [sum.todo && `${sum.todo} to book`, sum.buy && `${sum.buy} to buy`].filter(Boolean).join(', ') || 'All booked'}
        action={<button type="button" class="primary" aria-label="Add booking" onClick={add}>Add</button>}
      />
      {trip.bookings.length > 0 && !arranging && (
        <div class="bk-filter" role="group" aria-label="Show">
          {only('all', trip.bookings.length, 'All', `${trip.bookings.length} in all`)}
          {only('booked', sum.booked, 'Booked', `${sum.booked} booked`)}
          {sum.todo > 0 && only('todo', sum.todo, 'To book', `${sum.todo} still to book`)}
          {sum.buy > 0 && only('buy', sum.buy, 'To buy', `${sum.buy} to buy on the day`)}
        </div>
      )}
      {trip.bookings.length > 0 && (
        <div class="viewbtns">
          {!arranging && (
            <button type="button" class="ghost bk-sort" aria-label={`Sorted by ${SORT_LABEL[sort].toLowerCase()}. Tap to change.`} onClick={() => pickSort(sorts[(sorts.indexOf(sort) + 1) % sorts.length])}>
              <span aria-hidden="true">⇅</span>{SORT_LABEL[sort]}
            </button>
          )}
          {!arranging && <button type="button" class="ghost" onClick={toggleCompact}>{compact ? 'Expand' : 'Compact'}</button>}
          <button type="button" class={arranging ? 'primary' : 'ghost'} aria-pressed={arranging} onClick={() => { setArranging(!arranging); setFilter('all'); }}>{arranging ? 'Done' : 'Rearrange'}</button>
        </div>
      )}
      {!arranging && noRef.length > 0 && (
        <div class="bk-missing">
          {show === 'noref' ? (
            <>
              <span>Showing {noRef.length} without a reference</span>
              <button type="button" class="link" onClick={() => setFilter('all')}>Show all</button>
            </>
          ) : (
            <>
              <button type="button" class="link" onClick={() => setFilter('noref')}>{noRef.length} booked without a reference</button>
              <button
                type="button"
                class="x"
                aria-label="Hide this: they don’t need a reference"
                onClick={() => {
                  const before = dismissed;
                  dismiss([...before, ...noRef.map((b) => b.id)]);
                  toast('Hidden on this phone', { label: 'Undo', run: () => dismiss(before) });
                }}
              >×</button>
            </>
          )}
        </div>
      )}
      {!trip.bookings.length ? (
        <div class="placeholder">
          <p>No bookings yet. Add flights, hotels, trains and tickets here, with refs and QR codes you can show offline.</p>
          <button type="button" class="primary" onClick={add}>Add your first booking</button>
        </div>
      ) : arranging ? (
        <Arrange trip={trip} list={list} onMove={() => pickSort('mine')} />
      ) : (
        <>
        {earlier.length > 0 && (
          <Fold name="bk-earlier" title="Earlier" extra={`${earlier.length} finished`} class="bk-earlier" startClosed>
            <div class={`bgrid${compact ? ' compact' : ''}`}>{earlier.map(card)}</div>
          </Fold>
        )}
        <div class={`bgrid${compact ? ' compact' : ''}`}>
          {list.filter((b) => !earlier.includes(b)).map(card)}
        </div>
        </>
      )}
      <p class="note">Don’t save card numbers or passwords here. Tickets you attach stay on this phone unless you share them with your group.</p>
    </section>
  );
}

/** With `onToggle`, tapping the coloured top line folds the card again; `folded` shows only that line and the name. */
export function BookingCard({ trip, b, onEdit, folded = false, onToggle }: { trip: Trip; b: Booking; onEdit: () => void; folded?: boolean; onToggle?: () => void }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(b.ref);
      toast('Reference copied');
    } catch {
      toast('Copy isn’t allowed here: press and hold the reference to select it');
    }
  };
  const dayNums = b.dayIds.map((id) => trip.days.findIndex((d) => d.id === id) + 1).filter((n) => n > 0);
  const when = [b.kind, b.dateLine].filter(Boolean).join(' · ') || (dayNums.length ? `Day ${dayNums.join(', ')}` : 'Whole trip');
  // A paperclip when a ticket file for this booking is on this phone.
  const files = useAttachmentMeta(b.attachmentIds)?.length ?? 0;
  const badge = (
    <>
      {folded && b.pinned && <span class="pin" role="img" aria-label="Pinned" title="Pinned">📌</span>}
      <span class={`badge ${b.status === 'booked' ? 'ok' : b.status}`}>{b.status === 'todo' ? 'TO BOOK' : b.status === 'buy' ? 'TO BUY' : 'BOOKED'}</span>
      {files > 0 && <span class="clip" role="img" aria-label={`${files} file${files === 1 ? '' : 's'} attached`} title="Ticket file attached">📎</span>}
    </>
  );
  const top = (
    <>
      <span aria-hidden="true">{kindIcon(b.kind || b.title)}</span>
      <span>{when}</span>
    </>
  );
  if (folded)
    return (
      <article class={`bk ${b.status} folded`} id={'bk-' + b.id}>
        <button type="button" class="bk-fold" aria-expanded="false" onClick={onToggle}>
          <span class="bk-top">{top}</span>
          <span class="bk-name"><span>{b.title}</span><span>{badge}</span></span>
        </button>
      </article>
    );
  return (
    <article class={`bk ${b.status}`} id={'bk-' + b.id} aria-labelledby={'bkt-' + b.id}>
      {onToggle ? (
        <button type="button" class="bk-top bk-toggle" aria-expanded="true" aria-label={`Fold ${b.title}`} onClick={onToggle}>
          {top}
          <span class="fold-mark" aria-hidden="true">▴</span>
        </button>
      ) : (
        <div class="bk-top">{top}</div>
      )}
      <div class="bk-main">
        <div class="bk-head">
          <h3 id={'bkt-' + b.id}>
            <span>{b.title}</span><span>{badge}</span>
          </h3>
          <span class="bk-acts">
            <button type="button" class="roundbtn pin" aria-pressed={!!b.pinned} aria-label={`${b.pinned ? 'Unpin' : 'Pin'} ${b.title}`} title={b.pinned ? 'Pinned to the top' : 'Pin to the top'} onClick={() => updateTrip(trip.id, (t) => pinBooking(t, b.id, !b.pinned))}>📌</button>
            <button type="button" class="roundbtn" aria-label={`Edit ${b.title}`} title="Edit" onClick={onEdit}>✎</button>
          </span>
        </div>
        {b.details && <p><Linked text={b.details} /></p>}
        {b.seat && <p class="more"><b>{b.seat}</b></p>}
        {b.notes && <p class="more"><Linked text={b.notes} /></p>}
      </div>
      <div class="bk-stub">
        {b.ref ? (
          <div class="refrow">
            <span class="ref">Ref <b>{b.ref}</b></span>
            <button type="button" class="btn" onClick={copy} aria-label={`Copy reference ${b.ref}`}>Copy</button>
          </div>
        ) : lacksRef(b) && !dismissedRefs(trip.id).includes(b.id) ? (
          <p class="more">No reference saved yet.</p>
        ) : null}
        <AttachmentStrip ids={b.attachmentIds} caption={b.title + (b.ref ? ` · Ref ${b.ref}` : '')} tripId={trip.id} />
        {b.mapQuery && (
          <div class="links">
            <a href={/^https?:\/\//i.test(b.mapQuery) ? b.mapQuery : mapUrl(b.mapQuery)} target="_blank" rel="noopener">Open in Google Maps</a>
          </div>
        )}
      </div>
    </article>
  );
}

/** Rearrange mode: pin a booking to the top, or move it up and down within its group. */
function Arrange({ trip, list, onMove }: { trip: Trip; list: Booking[]; onMove: () => void }) {
  const move = async (id: string, dir: -1 | 1) => {
    await updateTrip(trip.id, (t) => moveBooking(t, id, dir));
    onMove();
  };
  return (
    <>
      <p class="hint">Pinned bookings stay at the top. Everyone on a shared trip sees the same order.</p>
      <ol class="bk-arrange">
        {list.map((b, i) => {
          const sameAbove = i > 0 && !list[i - 1].pinned === !b.pinned;
          const sameBelow = i < list.length - 1 && !list[i + 1].pinned === !b.pinned;
          return (
            <li key={b.id} class={b.pinned ? 'pinned' : undefined}>
              <span aria-hidden="true">{kindIcon(b.kind || b.title)}</span>
              <span class="t">{b.title}{' '}<StatusTag status={b.status} /></span>
              <button type="button" class="iconbtn" aria-pressed={!!b.pinned} aria-label={`${b.pinned ? 'Unpin' : 'Pin'} ${b.title}`} onClick={() => updateTrip(trip.id, (t) => pinBooking(t, b.id, !b.pinned))}>📌</button>
              <button type="button" class="iconbtn" aria-label={`Move ${b.title} up`} disabled={!sameAbove} onClick={() => move(b.id, -1)}>↑</button>
              <button type="button" class="iconbtn" aria-label={`Move ${b.title} down`} disabled={!sameBelow} onClick={() => move(b.id, 1)}>↓</button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
