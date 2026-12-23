import { useEffect, useState } from 'preact/hooks';
import { applyUpdate, isIos, promptInstall, usePwa } from './pwa';

/** "Update ready" and "Offline" notices, shown over every screen. */
export function PwaBanners() {
  const s = usePwa();
  // The offline notice covers the header, so it leaves after a few seconds.
  const [offlineNote, setOfflineNote] = useState(false);
  useEffect(() => {
    setOfflineNote(!s.online);
    if (s.online) return;
    const t = setTimeout(() => setOfflineNote(false), 6000);
    return () => clearTimeout(t);
  }, [s.online]);
  return (
    <>
      {s.updateReady && (
        <div class="pwa-update" role="status">
          <span>A new version is ready.</span>
          <button type="button" class="primary" onClick={applyUpdate}>Update</button>
        </div>
      )}
      {offlineNote && <div class="pwa-offline" role="status">Offline · maps you haven’t opened, weather and place lookups need internet</div>}
    </>
  );
}

const HIDE_KEY = 'tc.installHidden';

/** How to put the app on the home screen, until it's installed or dismissed. */
export function InstallCard() {
  const s = usePwa();
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === '1');
  if (s.installed || hidden) return null;
  const ios = isIos();
  if (!ios && !s.canPrompt) return null;
  return (
    <div class="box install">
      <h3>Put this app on your home screen</h3>
      <p>It then opens like any app, works with no signal, and your phone is far less likely to clear your trips.</p>
      {ios ? (
        <ol>
          <li>Open this page in <b>Safari</b>.</li>
          <li>Tap <b>Share</b> <span aria-hidden="true">(the square with an arrow)</span>.</li>
          <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
        </ol>
      ) : (
        <button type="button" class="primary" onClick={promptInstall}>Install</button>
      )}
      <button type="button" class="link" onClick={() => { localStorage.setItem(HIDE_KEY, '1'); setHidden(true); }}>Not now</button>
    </div>
  );
}
