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
    popupAnchor: [0, -size / 2],
  });
}

export interface MapHandle {
  /** `area`: points to show the surroundings of while there are no points to draw. */
  update(points: MapPoint[], line: boolean, area?: MapPoint[]): void;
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
  let fitted = '';
  let placed = false;
  const fit = (pts: MapPoint[]) => {
    placed = true;
    const b = L.latLngBounds(pts.map((p) => [p.lat, p.lng] as L.LatLngTuple));
    if (pts.length === 1) map.setView(b.getCenter(), 15);
    else {
      // Less of an edge on a low map, or it zooms out further than it needs to.
      const edge = el.clientHeight < 260 ? 18 : 28;
      map.fitBounds(b, { padding: [edge, edge], maxZoom: 16 });
    }
  };

  return {
    update(points, line, area = []) {
      layer.clearLayers();
      const pts = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
      if (line) {
        const route = pts.filter((p) => p.kind === 'stop' || p.kind === 'base');
        if (route.length > 1) {
          L.polyline(route.map((p) => [p.lat, p.lng] as L.LatLngTuple), { color: '#c8102e', weight: 3, opacity: 0.7, dashArray: '6 8' }).addTo(layer);
        }
      }
      for (const p of pts) {
        const m = L.marker([p.lat, p.lng], { icon: icon(p), draggable: !!p.draggable, keyboard: true, title: p.title, alt: p.title, riseOnHover: true });
        const links = (p.links ?? [])
          .map((l) => `<a href="${esc(l.href)}" target="_blank" rel="noopener">${esc(l.label)}</a>`)
          .join(' · ');
        if (opts.onSelect) {
          m.on('click', () => opts.onSelect!(p.id));
          m.on('keypress', (e) => { if ((e as L.LeafletKeyboardEvent).originalEvent.key === 'Enter') opts.onSelect!(p.id); });
        } else m.bindPopup(
          `<b>${esc(p.title)}</b>${p.subtitle ? `<br><span class="pp-sub">${esc(p.subtitle)}</span>` : ''}${links ? `<div class="pp-links">${links}</div>` : ''}`,
        );
        if (p.draggable && opts.onDrag) {
          m.on('dragend', () => {
            const ll = m.getLatLng();
            opts.onDrag!(p.id, ll.lat, ll.lng);
          });
        }
        m.addTo(layer);
      }
      // Re-fit only when the set of points changes, so dragging doesn't jump the view.
      const key = pts.map((p) => p.id).join('|');
      if (key !== fitted && pts.length) {
        fitted = key;
        fit(pts);
      } else if (!placed && area.length) fit(area);
      stops = line ? pts.filter((p) => p.kind === 'stop').map((p) => [p.lat, p.lng]) : [];
      drawArrows();
      setTimeout(() => map.invalidateSize(), 0);
    },
    destroy() {
      map.remove();
    },
  };
}
