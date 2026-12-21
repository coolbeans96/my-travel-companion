import { useEffect, useState } from 'preact/hooks';

/** App-wide install / update / connection state, shared by a few small banners. */
interface PwaState {
  updateReady: boolean;
  online: boolean;
  /** Android/desktop Chrome: the browser's own install prompt, saved for our button. */
  canPrompt: boolean;
  installed: boolean;
}

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const standalone = () =>
  typeof window !== 'undefined' &&
  (matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

let state: PwaState = {
  updateReady: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  canPrompt: false,
  installed: standalone(),
};
const listeners = new Set<() => void>();
const set = (patch: Partial<PwaState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export function usePwa(): PwaState {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return state;
}

let waiting: ServiceWorker | null = null;
let installEvent: InstallEvent | null = null;

export function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** Start everything. Called once from main.tsx. */
export function startPwa() {
  addEventListener('online', () => set({ online: true }));
  addEventListener('offline', () => set({ online: false }));
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallEvent;
    set({ canPrompt: true });
  });
  addEventListener('appinstalled', () => {
    installEvent = null;
    set({ canPrompt: false, installed: true });
  });

  // Ask the phone not to clear the trips when it runs low on space.
  navigator.storage?.persisted?.().then((p) => { if (!p) navigator.storage.persist?.().catch(() => {}); }).catch(() => {});

  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  navigator.serviceWorker
    .register('./sw.js')
    .then((reg) => {
      const watch = (w: ServiceWorker | null) => {
        if (!w) return;
        const check = () => {
          // Only an update when a version is already running this page.
          if (w.state === 'installed' && navigator.serviceWorker.controller) {
            waiting = w;
            set({ updateReady: true });
          }
        };
        check();
        w.addEventListener('statechange', check);
      };
      watch(reg.waiting);
      reg.addEventListener('updatefound', () => watch(reg.installing));
      // Look for a new version whenever the app comes back to the front.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    })
    .catch((e) => console.warn('Offline support unavailable', e));

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !waiting) return;
    reloading = true;
    location.reload();
  });
}

export function applyUpdate() {
  if (waiting) waiting.postMessage('SKIP_WAITING');
  else location.reload();
}

export async function promptInstall() {
  if (!installEvent) return;
  await installEvent.prompt();
  await installEvent.userChoice.catch(() => null);
  installEvent = null;
  set({ canPrompt: false });
}
