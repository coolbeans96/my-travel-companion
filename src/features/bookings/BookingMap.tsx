import { useState } from 'preact/hooks';
import type { Booking, Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { coordsFromText } from '../../logic/places';
import { geocode } from '../../ui/geocode';
import { TripMap } from '../../ui/map/TripMap';
import { directionsTo } from '../../ui/map/types';
import { kindIcon } from '../../logic/bookings';

const isLink = (s: string) => /^https?:\/\//i.test(s);

/** "Show map" on a booking card: looks the place up once, then keeps it. */
export function BookingMap({ trip, b }: { trip: Trip; b: Booking }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const q = b.mapQuery.trim();
  const current = b.geo && (b.geo.manual || b.geo.query === q) ? b.geo : null;

  const show = async () => {
    if (open) return setOpen(false);
    setErr('');
    if (current) return setOpen(true);
    const fromLink = coordsFromText(q);
    if (!fromLink && isLink(q)) return setErr('That link has no location in it (short links don’t). Paste the full Google Maps link in Edit.');
    if (!fromLink && !navigator.onLine) return setErr('Finding this place needs internet the first time.');
    setBusy(true);
    try {
      const hit = fromLink ?? (await geocode(q));
      if (!hit) return setErr(`OpenStreetMap couldn’t find “${q}”. Paste a full Google Maps link into the map search in Edit.`);
      await updateTrip(trip.id, (t) => {
        const x = t.bookings.find((y) => y.id === b.id);
        if (x) x.geo = { lat: +hit.lat.toFixed(6), lng: +hit.lng.toFixed(6), query: q, manual: !!fromLink };
      });
      setOpen(true);
    } catch {
      setErr('Couldn’t reach OpenStreetMap. Try again with internet.');
    } finally {
      setBusy(false);
    }
  };

  if (!q) return null;
  return (
    <>
      <button type="button" class="btn" aria-expanded={open} onClick={show} disabled={busy}>
        {busy ? 'Finding…' : open ? 'Hide map' : 'Show map'}
      </button>
      {err && <p class="more" role="alert" style="flex-basis:100%">{err}</p>}
      {open && current && (
        <div style="flex-basis:100%">
          <TripMap
            height={220}
            label={`Map for ${b.title}`}
            points={[{ id: b.id, lat: current.lat, lng: current.lng, kind: 'booking', badge: kindIcon(b.kind || b.title), title: b.title, subtitle: q, links: [{ label: 'Directions', href: directionsTo(current.lat, current.lng) }] }]}
          />
        </div>
      )}
    </>
  );
}

export const bookingMapHref = (q: string, mapUrl: (s: string) => string) => (isLink(q) ? q : mapUrl(q));
