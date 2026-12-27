import type { Phrasebook } from '../../model/schema';
import { updateTrip } from '../../db/trips';

/** Said instead of "Deleted" when someone else's change kept it from being deleted. */
export const CHANGED = 'Someone else changed or removed this meanwhile, so check it';

export const savePb = (tripId: string, fn: (pb: Phrasebook) => void) => updateTrip(tripId, (t) => { fn(t.phrasebook); });
