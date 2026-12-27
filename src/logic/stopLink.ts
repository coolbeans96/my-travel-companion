import type { GeoPin } from '../model/schema';
import { safeUrl } from '../model/util';
import { coordsFromText, readMapText } from './places';

/** A Google Maps share or link pasted into a stop's form: what it fills in, saves and pins. */

/** The name in a pasted share, to fill in as the stop's, or '' to leave it as it is. `filled` is the last name filled in this way; any other was typed by hand. */
export function nameFromShare(name: string, filled: string, now: string): string {
  const read = readMapText(now);
  const byHand = !!name.trim() && name !== filled;
  return !byHand && read.url ? read.name : '';
}

/** Short links come with a different tail each time they are shared. */
const sameLink = (a: string, b: string) => {
  const bare = (u: string) => (/^https?:\/\/([^/]+\.)?goo\.gl\//i.test(u) ? u.replace(/[?#].*$/, '') : u);
  return bare(a) === bare(b);
};

/** What is saved: only the link of a share, as older app versions open the text as it is. Search text stays, on one line. */
export function tidyMapText(text: string): string {
  const { url } = readMapText(text);
  return (url && safeUrl(url)) || text.replace(/\s+/g, ' ').trim();
}

/**
 * The stop's pin once its link box reads `now`. `base` is the link and pin that
 * belong together: as saved, or as picked. A different link is a different
 * place, so its pin goes. A first link keeps a pin added by hand, and one found
 * by name unless the share holds a name or address to look up instead. Taking
 * off a link that held the position takes the pin off too.
 */
export function geoAfterLink(base: { mapQuery: string; geo: GeoPin | null }, now: string): GeoPin | null {
  const old = readMapText(base.mapQuery).url;
  const read = readMapText(now);
  if (!read.url) return coordsFromText(base.mapQuery) && !read.coords ? null : base.geo;
  if (sameLink(read.url, old)) return base.geo;
  if (old) return null;
  return base.geo && !base.geo.manual && (read.name || read.address) ? null : base.geo;
}

/** What a share says about where a stop is. Not saved: used for the lookup right after saving. */
export interface ShareHint { name: string; address: string }

export function shareHint(text: string): ShareHint | null {
  const m = readMapText(text);
  return m.url && !coordsFromText(text) && (m.name || m.address) ? { name: m.name, address: m.address } : null;
}
