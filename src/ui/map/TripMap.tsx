import { useEffect, useRef, useState } from 'preact/hooks';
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
}: {
  points: MapPoint[];
  line?: boolean;
  label: string;
  height?: number;
  onDrag?: (id: string, lat: number, lng: number) => void;
  empty?: string;
  /** Keeps the map on screen, around these points, while there are none to draw. */
  area?: MapPoint[];
  /** Tapping a point calls this instead of showing its box. */
  onSelect?: (id: string) => void;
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
        handle.current.update(points, line, area);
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
    handle.current?.update(points, line, area);
  }, [points, line, area]);

  useEffect(
    () => () => {
      handle.current?.destroy();
      handle.current = null;
    },
    [],
  );

  if (!shown) return empty ? <p class="map-empty">{empty}</p> : null;

  return (
    <div class="tripmap" role="region" aria-label={label}>
      <div ref={el} class="tripmap-canvas" style={{ height: `${height}px` }} />
      {state === 'loading' && <p class="map-msg">Loading map…</p>}
      {state === 'failed' && <p class="map-msg">The map couldn’t load. The list still has every place.</p>}
      {!online && <p class="map-note">Offline: only map areas you’ve already looked at will show.</p>}
    </div>
  );
}
