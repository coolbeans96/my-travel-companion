import type { Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { parsePlacesText, PlacesFileError, toPlaces, type RawPlace } from '../../logic/places';

const MAX_BYTES = 30 * 1024 * 1024;

/** Read a CSV, KML, KMZ or GeoJSON file into raw places. */
export async function readPlacesFile(file: File): Promise<RawPlace[]> {
  if (file.size > MAX_BYTES) throw new PlacesFileError('That file is over 30 MB. Export one list at a time.');
  if (/\.kmz$/i.test(file.name)) {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(file);
    const kml = Object.keys(zip.files).find((n) => /\.kml$/i.test(n));
    if (!kml) throw new PlacesFileError('That KMZ has no KML inside.');
    return parsePlacesText(file.name.replace(/\.kmz$/i, '.kml'), await zip.files[kml].async('string'));
  }
  return parsePlacesText(file.name, await file.text());
}

/** Import into the trip. Returns a sentence describing what happened. */
export async function importPlaces(trip: Trip, file: File): Promise<string> {
  const rows = await readPlacesFile(file);
  if (!rows.length) return 'No places found in that file.';
  const res = toPlaces(trip, rows);
  if (!res.places.length) return `All ${rows.length} places in that file are already in this trip.`;
  await updateTrip(trip.id, (t) => {
    t.places.push(...res.places);
  });
  const n = res.places.length;
  const parts = [`Added ${n} place${n === 1 ? '' : 's'}${res.skipped ? ` (${res.skipped} already here)` : ''}.`];
  parts.push(`${res.matched} matched to your trip areas.`);
  if (res.noCoords) {
    parts.push(
      `${res.noCoords} had no location in the file, so they’re listed but not on the map${res.places.some((p) => p.areaGuessed) ? '; some areas were guessed from names' : ''}.`,
    );
  }
  return parts.join(' ');
}
