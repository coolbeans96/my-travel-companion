import { useEffect, useState } from 'preact/hooks';
import { db, getMeta } from '../../db/db';
import { useLive } from '../../db/live';
import { go, tripHref } from '../../router';
import { toast } from '../../ui/dialogs';
import { sharingAvailable } from '../../sync/config';
import { localTripId, parseInvite } from '../../sync/model';
import { engine, getShare, type JoinWait } from '../../sync/state';
import { isIos } from '../../ui/pwa';

const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** #/join/<share>/<code>: ask the owner to let this phone in, then wait. */
export function JoinPage({ shareId, code }: { shareId: string; code: string }) {
  const valid = !!parseInvite(`#/join/${shareId}/${code}`);
  const wait = useLive(async () => (await getMeta<JoinWait>('joinWait')) ?? null, []);
  const myName = useLive(async () => (await getMeta<string>('myName')) ?? '', []);
  // Joined and still in: an old copy kept after leaving or being removed doesn't count.
  const arrived = useLive(async () => {
    const id = localTripId(shareId);
    const s = await getShare(id);
    return !!s && !s.ended && !!(await db.trips.get(id));
  }, [shareId]);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [inBrowser, setInBrowser] = useState(false);

  useEffect(() => {
    if (arrived) {
      toast('You’ve joined the trip');
      go(tripHref(localTripId(shareId)));
    }
  }, [arrived]);

  useEffect(() => { document.title = 'Join a trip · My Travel Companion'; }, []);

  const value = name ?? myName ?? '';
  const waitingHere = wait && wait.shareId === shareId;

  const ask = async () => {
    const me = value.trim();
    if (!me) return setErr('Add your name, so the trip owner knows it’s you.');
    if (!navigator.onLine) return setErr('You’re offline. Joining needs the internet.');
    setErr('');
    setBusy(true);
    try {
      await db.meta.put({ key: 'myName', value: me });
      await (await engine()).requestJoin(shareId, code, me);
    } catch (e) {
      console.warn(e);
      setErr(e instanceof Error && e.name !== 'FirebaseError' && e.message ? e.message : 'Couldn’t send your request. Check your internet and try again.');
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => (await engine()).cancelJoin();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast('Link copied');
    } catch {
      toast('Copy isn’t allowed here: copy the link from the address bar');
    }
  };

  let body;
  if (!sharingAvailable || !valid) {
    body = <p>{!valid ? 'This invite link looks incomplete. Ask for it to be sent again.' : 'Sharing isn’t switched on in this version of the app yet.'}</p>;
  } else if (arrived === false && waitingHere && wait.status === 'waiting') {
    body = (
      <>
        <p class="sh-wait"><span class="spin" aria-hidden="true" /> Waiting for the trip owner to approve <b>{wait.name}</b>…</p>
        <p class="hint">Let them know you’ve asked: they approve you in the app. This page updates by itself, and you can close the app meanwhile.</p>
        <button type="button" class="ghost" onClick={cancel}>Cancel request</button>
      </>
    );
  } else if (waitingHere && wait.status !== 'waiting') {
    body = (
      <>
        <p>{wait.status === 'declined' ? 'The trip owner didn’t approve this request.' : 'Something went wrong while waiting.'} Ask them about it, or try again.</p>
        <button type="button" class="ghost" onClick={cancel}>OK</button>
      </>
    );
  } else if (arrived === false && !standalone() && !inBrowser) {
    body = (
      <>
        <p><b>Have My Travel Companion on your home screen?</b> Join from there, so the trip ends up in the app:</p>
        <ol>
          <li>Copy this link.</li>
          <li>Open <b>My Travel</b> from your home screen.</li>
          <li>Tap <b>Join</b> at the top, and paste the link.</li>
        </ol>
        <div class="btnrow">
          <button type="button" class="primary" onClick={copy}>Copy link</button>
          <button type="button" class="ghost" onClick={() => setInBrowser(true)}>Use the browser instead</button>
        </div>
        {isIos() && <p class="hint">On iPhone the home-screen app keeps its own storage, separate from Safari, so this matters.</p>}
      </>
    );
  } else {
    body = (
      <>
        <p>You’ve been invited to a trip. Ask to join, and the trip owner approves you.</p>
        <div class="field">
          <label for="jn-me">Your name</label>
          <input id="jn-me" type="text" maxLength={40} value={value} onInput={(e) => setName(e.currentTarget.value)} />
        </div>
        <p class="err" role="alert">{err}</p>
        <button type="button" class="primary" disabled={busy} onClick={ask}>{busy ? 'Sending…' : 'Ask to join'}</button>
      </>
    );
  }

  return (
    <>
      <header class="top">
        <div class="wrap">
          <div>
            <a class="back" href="#/">← Trips</a>
            <h1>Join a shared trip</h1>
          </div>
        </div>
      </header>
      <main class="wrap" id="main">
        <div class="box share">{body}</div>
      </main>
    </>
  );
}

/** Trip list "Join" button: paste an invite link. */
export async function joinFromLink(text: string | null) {
  if (!text) return;
  const inv = parseInvite(text);
  if (!inv) return toast('That isn’t an invite link. Copy the whole link and try again.');
  go(`#/join/${inv.shareId}/${inv.code}`);
}
