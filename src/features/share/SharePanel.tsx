import { useState } from 'preact/hooks';
import type { Trip } from '../../model/schema';
import { useLive } from '../../db/live';
import { getMeta, setMeta } from '../../db/db';
import { confirmDialog, toast } from '../../ui/dialogs';
import { sharingAvailable } from '../../sync/config';
import { inviteLink } from '../../sync/model';
import { engine, getShare, useLiveShare, type JoinRequest, type Member, type ShareInfo } from '../../sync/state';

const offlineMsg = 'You’re offline. Sharing needs the internet.';

/** Trip settings: share the trip, the invite link, who has joined. */
export function SharePanel({ trip }: { trip: Trip }) {
  const share = useLive(async () => (await getShare(trip.id)) ?? null, [trip.id]);
  if (!sharingAvailable || share === undefined) return null;
  return (
    <>
      <h3 class="sub" id="share-h">Share with your travel group</h3>
      {!share ? <StartSharing trip={trip} /> : share.role === 'owner' && !share.ended ? <OwnerPanel trip={trip} share={share} /> : <MemberPanel tripId={trip.id} share={share} />}
    </>
  );
}

function StartSharing({ trip }: { trip: Trip }) {
  const saved = useLive(async () => (await getMeta<string>('myName')) ?? '', []);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const value = name ?? (saved || trip.travellers[0]?.name || '');

  const start = async () => {
    const me = value.trim();
    if (!me) return toast('Add your name first');
    if (!navigator.onLine) return toast(offlineMsg);
    const ok = await confirmDialog(
      'Share this trip?',
      <>
        <p>The trip is copied to this app’s private online storage, and you get an invite link to send to your travel group.</p>
        <p>Only people you approve can see it. That includes your bookings and emergency notes. Photos stay on this phone, and so do ticket files unless you choose to share them.</p>
      </>,
      'Share',
    );
    if (!ok) return;
    setBusy(true);
    try {
      await setMeta('myName', me);
      await (await engine()).shareTrip(trip.id, me);
      toast('Shared. Now send the invite link.');
    } catch (e) {
      console.warn(e);
      toast('Couldn’t share the trip. Check your internet and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="box share">
      <p>Everyone you approve gets this trip on their phone and can edit it. Changes arrive on everyone’s phone within seconds, and changes made offline are sent once back online.</p>
      <p class="hint">You can make anyone view-only.</p>
      <div class="field">
        <label for="sh-me">Your name, as the others will see it</label>
        <input id="sh-me" type="text" maxLength={40} value={value} onInput={(e) => setName(e.currentTarget.value)} />
      </div>
      <button type="button" class="primary" disabled={busy} onClick={start}>{busy ? 'Sharing…' : 'Share this trip'}</button>
    </div>
  );
}

function OwnerPanel({ trip, share }: { trip: Trip; share: ShareInfo }) {
  const live = useLiveShare(trip.id);
  const others = live.members.filter((m) => m.role !== 'owner');
  const link = live.inviteCode ? inviteLink(location.href, share.shareId, live.inviteCode) : '';
  const run = async (what: (e: Awaited<ReturnType<typeof engine>>) => Promise<void>, done?: string) => {
    if (!navigator.onLine) return toast(offlineMsg);
    try {
      await what(await engine());
      if (done) toast(done);
    } catch (e) {
      console.warn(e);
      toast('That didn’t work. Check your internet and try again.');
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast('Invite link copied');
    } catch {
      toast('Copy isn’t allowed here: press and hold the link to copy it');
    }
  };
  const send = async () => {
    try {
      await navigator.share({ title: trip.name, text: `Join “${trip.name}” in My Travel Companion:`, url: link });
    } catch { /* closed the share sheet */ }
  };
  const stop = async () => {
    const ok = await confirmDialog(
      'Stop sharing?',
      <p>The online copy is deleted. Everyone else keeps their copy of the trip as it is now, but gets no more changes. Your copy stays on this phone.</p>,
      'Stop sharing',
      true,
    );
    if (ok) await run((e) => e.stopSharing(trip.id), 'Sharing stopped');
  };
  const remove = async (m: Member) => {
    const ok = await confirmDialog(
      `Remove ${m.name}?`,
      <>
        <p>{m.name} keeps the copy of the trip they have now, but gets no more changes and can’t change yours.</p>
        <p class="hint">To come back they’d have to ask with the invite link, and you’d approve them again.</p>
      </>,
      'Remove',
      true,
    );
    if (ok) await run((e) => e.removeMember(share.shareId, m.uid), `${m.name} was removed`);
  };

  return (
    <div class="box share">
      <p class="sh-status"><SyncStatus tripId={trip.id} /></p>
      <Requests tripId={trip.id} shareId={share.shareId} />

      <h4>Invite link</h4>
      {live.inviteOn && link ? (
        <>
          <input class="sh-link" type="text" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
          <div class="btnrow">
            {'share' in navigator && <button type="button" class="primary" onClick={send}>Send link</button>}
            <button type="button" class="ghost" onClick={copy}>Copy</button>
          </div>
          <p class="hint">Anyone with the link can <b>ask</b> to join. You approve each person here. Turn the link off once everyone has joined.</p>
        </>
      ) : (
        <p class="hint">{live.inviteCode ? 'The invite link is off: nobody new can ask to join.' : 'Loading…'}</p>
      )}
      {live.inviteCode && (
        <div class="btnrow">
          <label class="switch">
            <input type="checkbox" role="switch" checked={live.inviteOn} onChange={(e) => {
              const on = e.currentTarget.checked;
              void run((x) => x.setInviteOn(share.shareId, on), on ? 'Invite link on' : 'Invite link off: nobody new can ask to join');
            }} />
            <span>Invite link on</span>
          </label>
          <button type="button" class="btn" onClick={() => run((x) => x.newInviteCode(share.shareId), 'New link made: the old one no longer works')}>Make a new link</button>
        </div>
      )}

      <h4>Who’s in this trip</h4>
      <ul class="sh-members">
        {live.members.map((m) => (
          <li key={m.uid}>
            <b>{m.name}</b>
            {m.role === 'owner' ? (
              <span>{m.uid === live.myUid ? 'You · owner' : 'Owner'}</span>
            ) : (
              <span class="sh-acts">
                <label class="sh-role">
                  <span class="sr-only">{m.name} can</span>
                  <select
                    value={m.role}
                    onChange={(e) => {
                      const role = e.currentTarget.value as 'editor' | 'viewer';
                      void run((x) => x.setRole(share.shareId, m.uid, role), role === 'editor' ? `${m.name} can edit` : `${m.name} can only view`);
                    }}
                  >
                    <option value="editor">Can edit</option>
                    <option value="viewer">Can view</option>
                  </select>
                </label>
                <button type="button" class="btn" aria-label={`Remove ${m.name} from the shared trip`} onClick={() => remove(m)}>Remove</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {live.members.length === 1 && <p class="hint">Nobody has joined yet.</p>}
      {others.length > 0 && <HandOver trip={trip} others={others} />}
      <div class="btnrow">
        <button type="button" class="danger" onClick={stop}>Stop sharing</button>
      </div>
    </div>
  );
}

/** Make someone else the owner, e.g. before changing phones. */
function HandOver({ trip, others }: { trip: Trip; others: Member[] }) {
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = others.find((m) => m.uid === to) ?? others[0];
  const go = async () => {
    const ok = await confirmDialog(
      `Make ${pick.name} the owner?`,
      <>
        <p>{pick.name} will approve new people, choose who can edit, and be able to stop sharing. You stay in the trip and can still edit it.</p>
        <p class="hint">Only {pick.name} can hand it back.</p>
      </>,
      'Hand over',
    );
    if (!ok) return;
    if (!navigator.onLine) return toast(offlineMsg);
    setBusy(true);
    try {
      await (await engine()).handOver(trip.id, pick.uid);
      toast(`${pick.name} is now the owner`);
    } catch (e) {
      console.warn(e);
      toast('That didn’t work. Check your internet and try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <details class="sh-handover">
      <summary>Hand over this trip</summary>
      <p class="hint">
        Make someone else the owner. Do this before you change or reset your phone: the app knows you as the owner
        only on this phone, and without an owner nobody can approve or remove people.
      </p>
      <div class="btnrow">
        <label class="sh-role">
          <span class="sr-only">New owner</span>
          <select value={pick.uid} onChange={(e) => setTo(e.currentTarget.value)}>
            {others.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
          </select>
        </label>
        <button type="button" class="btn" disabled={busy} onClick={go}>Make owner</button>
      </div>
    </details>
  );
}

/** People waiting to join: shown in settings and at the top of the trip. */
export function Requests({ tripId, shareId }: { tripId: string; shareId: string }) {
  const live = useLiveShare(tripId);
  const [busy, setBusy] = useState('');
  if (!live.requests.length) return null;
  const act = async (r: JoinRequest, ok: boolean) => {
    if (!navigator.onLine) return toast(offlineMsg);
    setBusy(r.uid);
    try {
      const e = await engine();
      await (ok ? e.approve(shareId, r) : e.decline(shareId, r));
      toast(ok ? `${r.name} can now see and edit the trip` : `${r.name} was turned away`);
    } catch (err) {
      console.warn(err);
      toast('That didn’t work. Check your internet and try again.');
    } finally {
      setBusy('');
    }
  };
  return (
    <div class="sh-requests" role="status">
      {live.requests.map((r) => (
        <div key={r.uid} class="sh-req">
          <p><b>{r.name}</b> is asking to join this trip.</p>
          <div class="btnrow">
            <button type="button" class="primary" disabled={busy === r.uid} onClick={() => act(r, true)}>Approve</button>
            <button type="button" class="ghost" disabled={busy === r.uid} onClick={() => act(r, false)}>Decline</button>
          </div>
        </div>
      ))}
      <p class="hint">Only approve people you know: check with them that it’s really them.</p>
    </div>
  );
}

const ROLE_TEXT = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' } as const;

function MemberPanel({ tripId, share }: { tripId: string; share: ShareInfo }) {
  const live = useLiveShare(tripId);
  if (share.ended) {
    return (
      <div class="box share">
        <p>This trip is no longer shared with you: the owner stopped sharing it or took you out. Your copy stays on this phone and is yours to change.</p>
      </div>
    );
  }
  const leave = async () => {
    const ok = await confirmDialog(
      'Leave this trip?',
      <>
        <p>You stop getting changes from the others, and they stop getting yours. The trip stays on this phone as your own copy; you can delete it from your trips if you don’t need it.</p>
        <p class="hint">To come back you’d ask with the invite link again.</p>
      </>,
      'Leave',
      true,
    );
    if (!ok) return;
    if (!navigator.onLine) return toast(offlineMsg);
    try {
      await (await engine()).leave(tripId);
      toast('You left the trip. Your copy stays here.');
    } catch (e) {
      console.warn(e);
      toast('That didn’t work. Check your internet and try again.');
    }
  };
  return (
    <div class="box share">
      <p class="sh-status"><SyncStatus tripId={tripId} /></p>
      <p>
        Shared with you by <b>{share.ownerName || 'the trip owner'}</b>.{' '}
        {share.role === 'viewer'
          ? 'You can view it; they’ve made it view-only for you.'
          : 'Everyone’s changes appear here automatically, and yours on their phones.'}
      </p>
      {share.role !== 'viewer' && <p class="hint">If two people change the very same thing at the same time, the later change is kept.</p>}
      {live.members.length > 0 && (
        <>
          <h4>Who’s in this trip</h4>
          <ul class="sh-members">
            {live.members.map((m) => (
              <li key={m.uid}>
                <b>{m.name}</b>
                <span>{m.uid === live.myUid ? `You · ${ROLE_TEXT[m.role].toLowerCase()}` : ROLE_TEXT[m.role]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div class="btnrow">
        <button type="button" class="danger" onClick={leave}>Leave this trip</button>
      </div>
    </div>
  );
}

export function SyncStatus({ tripId }: { tripId: string }) {
  const { status } = useLiveShare(tripId);
  const text: Record<string, string> = {
    connecting: 'Connecting…',
    synced: '✓ Up to date',
    sending: 'Sending changes…',
    offline: 'Offline: changes will send when you’re back online',
    error: 'Not syncing right now. It will retry.',
    ended: 'No longer shared',
  };
  return <span class={`sh-dot sh-${status}`}>{text[status]}</span>;
}
