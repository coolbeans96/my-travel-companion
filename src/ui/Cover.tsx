import type { Trip } from '../model/schema';
import { isOwnCover } from '../db/trips';
import { useAttachmentUrl } from './useBlobUrl';
import lisbon from '../assets/covers/lisbon.svg';
import mountains from '../assets/covers/mountains.svg';
import coast from '../assets/covers/coast.svg';
import city from '../assets/covers/city.svg';

/** Illustrations bundled with the app, usable as `builtin:<name>`. */
const BUILTIN: Record<string, string> = { lisbon, mountains, coast, city };

/** `cover` value for the plain navy header, chosen on purpose. */
export const NO_COVER = 'none';

/**
 * The drawing shown until a trip has its own photo, picked from words in
 * its name: snow and mountains, beaches and islands, or a city for the rest.
 */
export function defaultCover(trip: Pick<Trip, 'name' | 'subtitle'>): string {
  const text = `${trip.name} ${trip.subtitle}`.toLowerCase();
  if (/snow|ski|mountain|alps|winter|hik|trek/.test(text)) return 'mountains';
  if (/beach|island|coast|sea\b|bali|maldives|resort|surf/.test(text)) return 'coast';
  return 'city';
}

type CoverTrip = Pick<Trip, 'cover'> & Partial<Pick<Trip, 'name' | 'subtitle'>>;

/** URL of a trip's cover image, or '' for the plain header. */
export function useCoverUrl(trip: CoverTrip): string {
  const cover = trip.cover ?? '';
  const own = useAttachmentUrl(isOwnCover(cover) ? cover : null);
  if (cover === NO_COVER) return '';
  if (cover.startsWith('builtin:')) return BUILTIN[cover.slice(8)] ?? '';
  if (!cover) return trip.name === undefined ? '' : BUILTIN[defaultCover({ name: trip.name, subtitle: trip.subtitle ?? '' })];
  return own;
}

/** Inline style that lays a navy fade over the photo, keeping white text readable. */
export function coverStyle(url: string, position: Trip['coverPosition']) {
  if (!url) return undefined;
  return {
    backgroundImage: `linear-gradient(180deg, rgba(14,30,52,.30) 0%, rgba(14,30,52,.55) 55%, rgba(14,30,52,.88) 100%), url("${url}")`,
    backgroundSize: 'cover',
    backgroundPosition: `center ${position}`,
  };
}
