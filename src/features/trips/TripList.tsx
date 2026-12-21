import { useLive } from '../../db/live';
import { listTrips } from '../../db/trips';
import { fmtDateRange, daysBetween, localToday } from '../../model/util';
import type { Trip } from '../../model/schema';
import { tripHref } from '../../router';
import { coverStyle, useCoverUrl } from '../../ui/Cover';
import { InstallCard } from '../../ui/PwaBanners';
import { addDemoTrip, duplicateTrip, exportTrip, importTrip, removeTrip, renameTrip } from './actions';
import { getMeta } from '../../db/db';
import { promptText } from '../../ui/dialogs';
import { sharingAvailable } from '../../sync/config';
import { allShares, type JoinWait } from '../../sync/state';
import { joinFromLink } from '../share/JoinPage';

export function countdown(trip: Trip, today = localToday()): string {
  if (today < trip.startDate) {
    const n = daysBetween(today, trip.startDate);
    return `${n} day${n === 1 ? '' : 's'} to go`;
  }
  if (today <= trip.endDate) return `Day ${daysBetween(trip.startDate, today) + 1} today`;
  return 'Trip complete';
}

function CardHead({ trip }: { trip: Trip }) {
  const url = useCoverUrl(trip);
  return (
    <a class={url ? 'open has-cover' : 'open'} href={tripHref(trip.id)} style={coverStyle(url, trip.coverPosition)}>
      <b>{trip.name}</b>
      <span>{fmtDateRange(trip.startDate, trip.endDate)}</span>
    </a>
  );
}

export function TripList() {
  const trips = useLive(listTrips, []);
  const hasDemo = trips?.some((t) => t.id.startsWith('demo-'));
  const shares = useLive(async () => new Map(await allShares()), []);
  const waiting = useLive(async () => (await getMeta<JoinWait>('joinWait')) ?? null, []);
  const join = async () => joinFromLink(await promptText('Join a shared trip', 'Paste the invite link you were sent', '', 'Join'));

  return (
    <>
      <header class="top">
        <div class="wrap">
          <div>
            <h1>Your trips</h1>
            <p>Saved on this device only. Export a trip to back it up or share it.</p>
          </div>
          <div class="actions">
            <a class="hbtn" href="#/new">New trip</a>
            <button type="button" class="hbtn" onClick={importTrip}>Import</button>
            {sharingAvailable && <button type="button" class="hbtn" onClick={join}>Join</button>}
          </div>
        </div>
      </header>
      <main class="wrap" id="main">
        <InstallCard />
        {waiting && (
          <p class="sh-bar">
            {waiting.status === 'waiting' ? 'Waiting for approval to join a shared trip.' : 'Your request to join a trip wasn’t approved.'}{' '}
            <a href={`#/join/${waiting.shareId}/${waiting.code}`}>Open</a>
          </p>
        )}
        {!trips ? (
          <p class="empty">Loading…</p>
        ) : !trips.length ? (
          <div class="placeholder">
            <p>No trips yet.</p>
            <div class="btnrow" style="justify-content:center;margin-top:12px">
              <a class="primary" href="#/new" style="text-decoration:none;display:inline-flex;align-items:center">Create a trip</a>
              <button type="button" class="ghost" onClick={importTrip}>Import a trip file</button>
              <button type="button" class="ghost" onClick={addDemoTrip}>Add the demo trip</button>
            </div>
          </div>
        ) : (
          <ul class="trips">
            {trips.map((t) => (
              <li class="tripcard" key={t.id}>
                <CardHead trip={t} />
                <div class="meta">
                  <span>{countdown(t)}</span>
                  <span>{t.travellers.map((x) => x.name).join(', ')}</span>
                  <span>{t.baseCurrency}</span>
                  {shares?.get(t.id) && !shares.get(t.id)!.ended && (
                    <span class="sh-tag">{shares.get(t.id)!.role === 'owner' ? 'Shared by you' : `Shared by ${shares.get(t.id)!.ownerName || 'others'}`}</span>
                  )}
                </div>
                <div class="btnrow">
                  <button type="button" class="btn" onClick={() => renameTrip(t)} aria-label={`Rename ${t.name}`}>Rename</button>
                  <button type="button" class="btn" onClick={() => duplicateTrip(t)} aria-label={`Duplicate ${t.name}`}>Duplicate</button>
                  <button type="button" class="btn" onClick={() => exportTrip(t)} aria-label={`Export ${t.name}`}>Export</button>
                  <button type="button" class="btn" onClick={() => removeTrip(t)} aria-label={`Delete ${t.name}`}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {trips && trips.length > 0 && !hasDemo && (
          <p class="note">
            Want to look around first? <button type="button" class="btn" onClick={addDemoTrip}>Add the demo trip</button>
          </p>
        )}
        <p class="note">
          Your trips never leave this phone unless you export them. Don’t store card numbers or passwords here.
        </p>
      </main>
    </>
  );
}
