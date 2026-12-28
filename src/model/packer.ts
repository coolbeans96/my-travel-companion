import type { Id, PackingItem } from './schema';

/*
 * Who packs an item: each person their own, any one of them ("Shared"), or a
 * named person (`packer`), who may pack it for someone else.
 *
 * When a named person ticks it, the tick is kept under everyone who NEEDS the
 * item. Older versions of the app drop `packer`, and any tick from someone who
 * doesn't need the item. And with all of them ticked, someone being taken off
 * on one phone never undoes, or brings back, a tick made on another.
 */

export const OWN = '';
export const ANYONE = '*';

/** The choice as it is now: OWN, ANYONE or a person's id. */
export const packerChoice = (k: PackingItem): string => k.packer ?? (k.shared && k.travellerIds.length > 1 ? ANYONE : OWN);

/** The ticks of an item its packer has packed. Theirs first: older versions show that name. */
const allTicks = (k: PackingItem, packer: Id) => [...k.travellerIds].sort((a, b) => Number(b === packer) - Number(a === packer));

/** Several people's item with a named packer is a shared one; your own item needs no packer. */
export function tidyPacker(k: PackingItem): PackingItem {
  const { packer, ...rest } = k;
  if (!packer) return rest;
  if (k.travellerIds.length === 1 && k.travellerIds[0] === packer) return { ...rest, shared: false };
  return { ...k, shared: k.travellerIds.length > 1 };
}

/** Ticked by the named packer, for whoever needs it. */
export const packedFor = (k: PackingItem, on: boolean): PackingItem => ({ ...k, packedBy: on ? allTicks(k, k.packer!) : [] });

/** Choose who packs it. A tick only stays if whoever ticked it is still the one packing. */
export function setPacker(k: PackingItem, order: Id[], pick: string): PackingItem {
  const alone = k.travellerIds.length === 1;
  const choice = alone && (pick === ANYONE || pick === k.travellerIds[0]) ? OWN : pick;
  const named = choice !== OWN && choice !== ANYONE;
  if ((named && !order.includes(choice)) || packerChoice(k) === choice) return k;
  const did = k.packer ? (k.packedBy.length ? [k.packer] : []) : k.shared ? k.packedBy.slice(0, 1) : k.packedBy;
  const { packer: _was, ...rest } = k;
  // From "each their own", one person's tick doesn't mean everyone's is packed.
  if (named) return tidyPacker(packedFor({ ...rest, packer: choice }, k.shared && did.includes(choice)));
  const theirs = did.filter((t) => k.travellerIds.includes(t));
  const any = choice === ANYONE;
  return { ...rest, shared: any, packedBy: any ? theirs.slice(0, 1) : theirs };
}

/** Put a named packer back (Undo), leaving the tick as it is. */
export const withPacker = (k: PackingItem, order: Id[], packer?: Id): PackingItem =>
  tidyPacker(packer && order.includes(packer) ? { ...k, packer } : k);

/**
 * Someone no longer needs it. What a named person packed for the others stays
 * packed. Ticks never move to someone else: another phone may just have
 * cleared them, and unpacked by mistake is safer than packed by mistake.
 */
export const dropNeeder = (k: PackingItem, tid: Id): PackingItem =>
  tidyPacker({ ...k, travellerIds: k.travellerIds.filter((t) => t !== tid), packedBy: k.packedBy.filter((t) => t !== tid) });

/** Someone leaves the trip: what they were packing for others is to be packed again. */
export function dropPerson(k: PackingItem, tid: Id): PackingItem {
  const { packer, ...rest } = k;
  return dropNeeder(packer === tid ? { ...rest, packedBy: [] } : k, tid);
}
