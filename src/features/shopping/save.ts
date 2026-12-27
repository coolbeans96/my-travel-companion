import type { Trip } from '../../model/schema';
import { updateTrip } from '../../db/trips';
import { toast } from '../../ui/dialogs';
import { findPlace } from '../../ui/findPlace';
import { offerPins } from '../../ui/pins';
import { placeShop, shopLookups, syncShopping } from '../../logic/shopping';

/** Shops already offered a pin this session. */
const askedShops = new Set<string>();

/** Save a change to the list and keep Places in step. New shops are then found on the map in the background. */
export async function saveShopping(tripId: string, fn: (t: Trip) => void) {
  const t = await updateTrip(tripId, (d) => {
    fn(d);
    syncShopping(d);
  });
  void lookUp(t).catch((e) => console.warn('Shops not looked up', e));
}

async function lookUp(t: Trip) {
  const todo = shopLookups(t);
  if (!todo.length || !navigator.onLine) return;
  let found = 0;
  const missed: string[] = [];
  for (const { placeId, q, address } of todo) {
    try {
      const hit = await findPlace(t, q, address);
      if (!hit) { missed.push(q); continue; }
      // Pinned by hand, or given another link, while this was looking: leave it.
      await updateTrip(t.id, (d) => { if (shopLookups(d).some((x) => x.placeId === placeId && x.q === q)) placeShop(d, placeId, hit.lat, hit.lng); });
      found++;
    } catch {
      missed.push(q);
    }
  }
  const foundMsg = found === 1 ? 'Shop added to Places, on the map' : `${found} shops added to Places, on the map`;
  // Offer to pin the shops not found, once per shop in this session (saving again shouldn't nag).
  const ask = todo.filter((x) => missed.includes(x.q) && !askedShops.has(x.placeId));
  for (const x of ask) askedShops.add(x.placeId);
  if (ask.length) {
    if (found) toast(foundMsg);
    const added = await offerPins(ask.map((x) => ({ name: x.q, save: async (c) => { await updateTrip(t.id, (d) => placeShop(d, x.placeId, c.lat, c.lng)); } })));
    if (added) toast(added === 1 ? 'Pin added' : `${added} pins added`);
  } else if (missed.length) toast(`${missed.join(', ')} isn’t on the map yet: add the pin in Places.`);
  else if (found) toast(foundMsg);
}
