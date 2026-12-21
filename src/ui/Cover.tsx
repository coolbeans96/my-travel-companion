import type { Trip } from '../model/schema';
import { isOwnCover } from '../db/trips';
import { useAttachmentUrl } from './useBlobUrl';
import lisbon from '../assets/covers/lisbon.svg';

/** Illustrations bundled with the app, usable as `builtin:<name>`. */
const BUILTIN: Record<string, string> = { lisbon };

/** URL of a trip's cover image, or '' for none. */
export function useCoverUrl(trip: Pick<Trip, 'cover'>): string {
  const cover = trip.cover ?? '';
  const own = useAttachmentUrl(isOwnCover(cover) ? cover : null);
  if (cover.startsWith('builtin:')) return BUILTIN[cover.slice(8)] ?? '';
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
