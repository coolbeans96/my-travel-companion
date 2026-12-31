/* Loaded on demand: Leaflet and its CSS only download when a map is first shown. */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { routeArrows } from './arrows';
import type { MapPoint } from './types';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function icon(p: MapPoint): L.DivIcon {
  const size = p.kind === 'place' ? 22 : 30;
  return L.divIcon({
    className: `mk mk-${p.kind}${p.dim ? ' dim' : ''}`,
    html: `<span${p.color && /^#[0-9a-f]{3,8}$/i.test(p.color) ? ` style="--c:${p.color}"` : ''}>${p.badge ? esc(p.badge) : ''}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

/** Further than this from every pin, the map stays put: going there would lose the trip. */
const FAR_KM = 50;
/** Everything about the points except how they are coloured. */
const shape = (pts: MapPoint[], line: boolean) => JSON.stringify([line, pts.map(({ color: _c, dim: _d, ...rest }) => rest)]);

export interface MapHandle {
  /** `area`: points to show the surroundings of while there are no points to draw. `view`: what the map is of. */
  update(points: MapPoint[], line: boolean, area?: MapPoint[], view?: string): void;
  /** Draw, or move, the dot for where this phone is. */
  setMe(lat: number, lng: number, accuracy: number): void;
  /** Bring that dot and the nearest pin into view. When every pin is far away: how many km, and the map stays put. */
  goToMe(): number | null;
  destroy(): void;
}

export function createMap(
  el: HTMLElement,
  opts: { onDrag?: (id: string, lat: number, lng: number) => void; onSelect?: (id: string) => void },
): MapHandle {
  // Phones pinch or double-tap to zoom; the + and − buttons are only for a mouse.
  const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const map = L.map(el, { zoomControl: mouse, attributionControl: true, tap: true } as L.MapOptions);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    crossOrigin: true,
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  // Arrows along the day's line, in the order of the stops. Which ones fit depends on the zoom.
  const arrows = L.layerGroup().addTo(map);
  let stops: L.LatLngTuple[] = [];
  const drawArrows = () => {
    arrows.clearLayers();
    if (!placed) return;
    for (const a of routeArrows(stops.map((s) => map.project(s)))) {
      L.marker(map.unproject([a.x, a.y]), {
        icon: L.divIcon({
          className: 'mk-arrow',
          html: `<svg viewBox="-10 -10 20 20" style="transform:rotate(${a.angle.toFixed(1)}deg)" aria-hidden="true"><path d="M-7 -7.5L9 0L-7 7.5L-3.5 0Z"/></svg>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
        interactive: false,
        keyboard: false,
        zIndexOffset: -10000, // under the numbers
      }).addTo(arrows);
    }
  };
  map.on('zoomend', drawArrows);
  // The box on the page changes size: expanded, turned sideways.
  const sized = new ResizeObserver(() => map.invalidateSize());
  sized.observe(el);
  const markers = new Map<string, L.Marker>();
  let drawn = '';
  let around: MapPoint[] = [];
  let me: { dot: L.CircleMarker; ring: L.Circle } | null = null;
  let fitted: string | null = null;
  /** The view as last chosen here: anything else means the person moved the map. */
  let left = '';
  const viewNow = () => `${map.getCenter()}${map.getZoom()}`;
  let placed = false;
  const fit = (pts: MapPoint[]) => {
    placed = true;
    const b = L.latLngBounds(pts.map((p) => [p.lat, p.lng] as L.LatLngTuple));
    if (pts.length === 1) map.setView(b.getCenter(), 15, { animate: false });
    else {
      // Less of an edge on a low map, or it zooms out further than it needs to.
      const edge = el.clientHeight < 260 ? 18 : 28;
      map.fitBounds(b, { padding: [edge, edge], maxZoom: 16, animate: false });
    }
    left = viewNow();
  };

  // One box for the whole map: a pin's details, or a list when pins lie on top of each other.
  let current: MapPoint[] = [];
  let boxOf = '';
  const popup = L.popup({ autoPanPaddingBottomRight: [8, 8] });
  map.on('popupclose', () => { boxOf = ''; });
  const size = (p: MapPoint) => (p.kind === 'place' ? 22 : 30);
  const openBox = (p: MapPoint, content: HTMLElement) => {
    // Clear of the button in the top corner.
    const corner = el.parentElement?.querySelector('.map-corner')?.getBoundingClientRect();
    const top = corner ? corner.bottom - el.getBoundingClientRect().top + 4 : 8;
    Object.assign(popup.options, {
      offset: L.point(0, 7 - size(p) / 2),
      autoPanPaddingTopLeft: [8, top],
      maxHeight: Math.max(110, Math.min(260, el.clientHeight - top - 50)),
    });
    // Opened afresh, so the map moves only as far as this content needs.
    map.closePopup();
    popup.setContent(content).setLatLng([p.lat, p.lng]).openOn(map);
    boxOf = p.id;
  };
  const button = (cls: string, html: string, run: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.innerHTML = html;
    b.addEventListener('click', (e) => {
      // Its box is replaced: the map would take this for a tap beside the box, and close it.
      e.stopPropagation();
      run();
    });
    return b;
  };
  const showOne = (p: MapPoint, stack: MapPoint[] = []) => {
    const links = (p.links ?? [])
      .map((l) => `<a href="${esc(l.href)}" target="_blank" rel="noopener">${esc(l.label)}</a>`)
      .join(' · ');
    const box = document.createElement('div');
    box.innerHTML = `<b>${esc(p.title)}</b>${p.subtitle ? `<br><span class="pp-sub">${esc(p.subtitle)}</span>` : ''}${links ? `<div class="pp-links">${links}</div>` : ''}`;
    if (stack.length) box.append(button('pp-back', `‹ All ${stack.length} here`, () => showStack(p, stack)));
    openBox(p, box);
    opts.onSelect?.(p.id);
  };
  const showStack = (p: MapPoint, stack: MapPoint[]) => {
    const box = document.createElement('div');
    box.className = 'pp-list';
    box.innerHTML = `<b>${stack.length} here</b>`;
    for (const x of stack) {
      const name = x.badge && !x.title.startsWith(`${x.badge}. `) ? `${esc(x.badge)} ${esc(x.title)}` : esc(x.title);
      box.append(button('pp-item', name, () => showOne(x, stack)));
    }
    openBox(p, box);
  };
  const tapped = (id: string) => {
    const p = current.find((x) => x.id === id);
    if (!p) return;
    // Pins that touch this one on the screen, at this zoom.
    const at = (x: MapPoint) => map.latLngToContainerPoint([x.lat, x.lng]);
    const stack = current.filter((x) => at(x).distanceTo(at(p)) < (size(x) + size(p)) / 2);
    if (stack.length > 1) showStack(p, stack);
    else showOne(p);
  };

  return {
    update(points, line, area = [], view = '') {
      const pts = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
      current = pts;
      around = pts.length ? pts : area;
      // Only colours changed, as when a pin is chosen: recolour, so its open box stays.
      const now = shape(pts, line) + view;
      if (pts.length && now === drawn) {
        for (const p of pts) {
          const pin = markers.get(p.id);
          const fresh = icon(p);
          if (!pin) continue;
          pin.options.icon = fresh;
          const node = pin.getElement();
          node?.classList.toggle('dim', !!p.dim);
          if (node) node.innerHTML = fresh.options.html as string;
        }
        return;
      }
      drawn = now;
      layer.clearLayers();
      markers.clear();
      if (line) {
        const route = pts.filter((p) => p.kind === 'stop' || p.kind === 'base');
        if (route.length > 1) {
          L.polyline(route.map((p) => [p.lat, p.lng] as L.LatLngTuple), { color: '#c8102e', weight: 3, opacity: 0.7, dashArray: '6 8' }).addTo(layer);
        }
      }
      for (const p of pts) {
        const m = L.marker([p.lat, p.lng], { icon: icon(p), draggable: !!p.draggable, keyboard: true, title: p.title, alt: p.title, riseOnHover: true });
        m.on('click', () => tapped(p.id));
        m.on('keypress', (e) => { if ((e as L.LeafletKeyboardEvent).originalEvent.key === 'Enter') tapped(p.id); });
        if (p.draggable && opts.onDrag) {
          m.on('dragend', () => {
            const ll = m.getLatLng();
            opts.onDrag!(p.id, ll.lat, ll.lng);
          });
        }
        m.addTo(layer);
        markers.set(p.id, m);
      }
      if (boxOf && !pts.some((p) => p.id === boxOf)) map.closePopup();
      // Hiding or adding pins leaves the map alone, unless there would be something new to miss.
      if (pts.length) {
        const seen = pts.filter((p) => placed && map.getBounds().contains([p.lat, p.lng])).length;
        if (view !== fitted || !seen || (seen < pts.length && viewNow() === left)) fit(pts);
        fitted = view;
      } else if (!placed && area.length) fit(area);
      stops = line ? pts.filter((p) => p.kind === 'stop').map((p) => [p.lat, p.lng]) : [];
      drawArrows();
      setTimeout(() => map.invalidateSize(), 0);
    },
    setMe(lat, lng, accuracy) {
      const at: L.LatLngTuple = [lat, lng];
      if (me) {
        me.dot.setLatLng(at);
        me.ring.setLatLng(at).setRadius(accuracy);
        return;
      }
      me = {
        ring: L.circle(at, { radius: accuracy, stroke: false, fillColor: '#1a73e8', fillOpacity: 0.15, interactive: false }),
        dot: L.circleMarker(at, { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1, interactive: false, className: 'mk-me' }),
      };
      if (placed) {
        me.ring.addTo(map);
        me.dot.addTo(map);
      }
    },
    goToMe() {
      if (!me) return null;
      const at = me.dot.getLatLng();
      let near: L.LatLng | null = null;
      for (const p of around) {
        const ll = L.latLng(p.lat, p.lng);
        if (!near || at.distanceTo(ll) < at.distanceTo(near)) near = ll;
      }
      const km = near ? at.distanceTo(near) / 1000 : 0;
      if (km > FAR_KM) return Math.round(km);
      map.fitBounds(L.latLngBounds([at, near ?? at]), { padding: [54, 54], maxZoom: 16 });
      return null;
    },
    destroy() {
      sized.disconnect();
      map.remove();
    },
  };
}
