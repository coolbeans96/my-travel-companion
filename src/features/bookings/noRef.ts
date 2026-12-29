/** Bookings that aren't meant to have a reference, dismissed on this phone, for each trip. */
const key = (tripId: string) => 'tc.bknoref.' + tripId;

export function dismissedRefs(tripId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key(tripId)) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function setDismissedRefs(tripId: string, ids: string[]) {
  try { localStorage.setItem(key(tripId), JSON.stringify([...new Set(ids)])); } catch { /* not kept: fine */ }
}
