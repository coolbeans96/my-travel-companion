import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { MapHandle } from './leafletMap';
import type { MapPoint } from './types';

/**
 * An OpenStreetMap map of some points. Leaflet loads the first time a map
 * is shown. The lists next to each map stay the accessible way to read
 * the same information.
 */
export function TripMap({
  points,
  line = false,
  label,
  height = 280,
  onDrag,
  empty,
  area,
  onSelect,
  view = '',
  children,
}: {
  points: MapPoint[];
  line?: boolean;
  label: string;
  height?: number;
  onDrag?: (id: string, lat: number, lng: number) => void;
  empty?: string;
  /** Keeps the map on screen, around these points, while there are none to draw. */
  area?: MapPoint[];
  /** A point's box was opened, by its pin or from the list of pins on top of each other. */
  onSelect?: (id: string) => void;
  /** What the map is of. While it stays the same, showing or hiding pins leaves the map where the person moved it. */
  view?: string;
  /** More buttons to lay over the map. */
  children?: ComponentChildren;
}) {
  const shown = points.length > 0 || !!area?.length;
  const el = useRef<HTMLDivElement>(null);
  const handle = useRef<MapHandle | null>(null);
  const dragRef = useRef(onDrag);
  dragRef.current = onDrag;
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', off);
    };
  }, []);

  // Expanded is a step in the phone's history, so Back closes it. The address stays the same.
  const [full, setFull] = useState(() => !!history.state?.bigMap);
  const box = useRef<HTMLDivElement>(null);
  /** One step back is enough, however often Close is tapped. */
  const closing = useRef(false);
  const shrink = () => {
    if (closing.current) return;
    closing.current = true;
    history.back();
  };
  useEffect(() => {
    const on = () => {
      closing.current = false;
      setFull(!!history.state?.bigMap);
    };
    addEventListener('popstate', on);
    return () => removeEventListener('popstate', on);
  }, []);
  const expand = () => {
    history.pushState({ ...history.state, bigMap: true }, '');
    setFull(true);
  };
  const wasFull = useRef(false);
  useLayoutEffect(() => {
    if (full !== wasFull.current) box.current?.querySelector<HTMLElement>(full ? '.map-close' : '.map-expand')?.focus({ preventScroll: true });
    wasFull.current = full;
    if (!full || !shown) return;
    // The page behind stays where it is.
    const root = document.documentElement;
    root.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') shrink(); };
    addEventListener('keydown', key);
    return () => {
      root.style.overflow = '';
      removeEventListener('keydown', key);
    };
  }, [full, shown]);

  // Where this phone is: asked for only on a tap, followed until the map closes, never saved.
  const [locating, setLocating] = useState<'off' | 'finding' | 'on'>('off');
  const [meNote, setMeNote] = useState('');
  const watch = useRef<number | null>(null);
  const stopWatch = () => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
  };
  const showMe = () => {
    const km = handle.current?.goToMe();
    setMeNote(km ? `You’re about ${km.toLocaleString()} km from the nearest pin, so the map stays here.` : '');
  };
  const nearMe = () => {
    if (locating === 'on') return showMe();
    if (locating === 'finding') return;
    if (!navigator.geolocation) return setMeNote('This phone can’t share its location with the app.');
    setMeNote('');
    setLocating('finding');
    let first = true;
    watch.current = navigator.geolocation.watchPosition(
      ({ coords }) => {
        handle.current?.setMe(coords.latitude, coords.longitude, coords.accuracy);
        if (!first) return;
        first = false;
        setLocating('on');
        showMe();
      },
      (e) => {
        // A gap in the signal, once found, passes by itself.
        if (!first && e.code !== e.PERMISSION_DENIED) return;
        stopWatch();
        setLocating('off');
        setMeNote(e.code === e.PERMISSION_DENIED
          ? 'Location is off for this app. Allow it in your phone’s settings, then try again.'
          : 'Couldn’t find where you are. Try again, outdoors if you can.');
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 },
    );
  };
  useEffect(() => {
    if (shown) return;
    stopWatch();
    setLocating('off');
    setMeNote('');
  }, [shown]);
  useEffect(() => stopWatch, []);

  useEffect(() => {
    if (!shown) {
      // Its box has gone from the page: start a new map when there are points again.
      handle.current?.destroy();
      handle.current = null;
      setState('loading');
      return;
    }
    let gone = false;
    import('./leafletMap')
      .then(({ createMap }) => {
        if (gone || !el.current || handle.current) return;
        handle.current = createMap(el.current, {
          onDrag: (id, lat, lng) => dragRef.current?.(id, lat, lng),
          onSelect: onSelect && ((id) => selectRef.current?.(id)),
        });
        handle.current.update(points, line, area, view);
        setState('ready');
      })
      .catch((e) => {
        console.error(e);
        if (!gone) setState('failed');
      });
    return () => {
      gone = true;
    };
  }, [shown]);

  useEffect(() => {
    handle.current?.update(points, line, area, view);
  }, [points, line, area, view]);

  useEffect(
    () => () => {
      handle.current?.destroy();
      handle.current = null;
    },
    [],
  );

  if (!shown) return empty ? <p class="map-empty">{empty}</p> : null;

  return (
    <div ref={box} class={`tripmap${full ? ' full' : ''}`} role={full ? 'dialog' : 'region'} aria-modal={full || undefined} aria-label={label}>
      <div class="map-view" style={{ height: `${height}px` }}>
        <div ref={el} class="tripmap-canvas" />
        {state === 'loading' && <p class="map-msg">Loading map…</p>}
        {state === 'failed' && <p class="map-msg">The map couldn’t load. The list still has every place.</p>}
        {full ? (
          <button type="button" class="roundbtn map-corner map-close" aria-label="Close map" title="Close map" onClick={shrink}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3L13 13M13 3L3 13" /></svg>
          </button>
        ) : (
          <button type="button" class="roundbtn map-corner map-expand" aria-label="Expand map" title="Expand map" onClick={expand}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 2H14V6M14 2L9.5 6.5M6 14H2V10M2 14L6.5 9.5" /></svg>
          </button>
        )}
        {state === 'ready' && (
          <button type="button" class={`roundbtn map-me ${locating}`} aria-label={locating === 'finding' ? 'Finding where you are' : 'Near me'} title="Near me" onClick={nearMe}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.5" /><path d="M8 1V3.5M8 12.5V15M1 8H3.5M12.5 8H15" /></svg>
          </button>
        )}
        {children}
      </div>
      <div role="status">
        {locating === 'finding' && <p class="map-note calm">Finding where you are…</p>}
        {meNote && <p class="map-note calm">{meNote}</p>}
      </div>
      {!online && <p class="map-note">Offline: only map areas you’ve already looked at will show.</p>}
    </div>
  );
}
