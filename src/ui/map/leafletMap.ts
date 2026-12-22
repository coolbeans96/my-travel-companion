/* Loaded on demand: Leaflet and its CSS only download when a map is first shown. */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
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
  update(points: MapPoint[], line: boolean): void;
  destroy(): void;
}

export function createMap(
  el: HTMLElement,
  opts: { onDrag?: (id: string, lat: number, lng: number) => void },
): MapHandle {
  const map = L.map(el, { zoomControl: true, attributionControl: true, tap: true } as L.MapOptions);
  // CARTO's Voyager map: OpenStreetMap data with place names in English where known (OSM's own tiles use local script).
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png', {
    maxZoom: 19,
    subdomains: 'abcd',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>',
    crossOrigin: true,
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  let fitted = '';

  return {
    update(points, line) {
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
        m.bindPopup(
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
        const b = L.latLngBounds(pts.map((p) => [p.lat, p.lng] as L.LatLngTuple));
        if (pts.length === 1) map.setView(b.getCenter(), 15);
        else map.fitBounds(b, { padding: [28, 28], maxZoom: 16 });
      }
      setTimeout(() => map.invalidateSize(), 0);
    },
    destroy() {
      map.remove();
    },
  };
}
