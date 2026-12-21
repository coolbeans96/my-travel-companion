/**
 * Three-way merge for shared trips.
 *
 *   base   - the version both phones last agreed on
 *   ours   - this phone's version (with its unsent changes)
 *   theirs - the version online (with other people's changes)
 *
 * Changes to different things are all kept: two people adding expenses, one
 * moving a stop while another renames a day, ticks on different packing items.
 * Lists of things with an `id` (days, stops, bookings, expenses…) are merged
 * item by item. Lists of plain values (who has packed an item, which days a
 * booking is on…) are merged as sets. Only when both sides changed the very
 * same value does "ours" win: this phone is the one saving now, so the later
 * edit wins.
 */

type Json = unknown;
type Obj = Record<string, Json>;

const isObj = (v: Json): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function deepEqual(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (isObj(a)) {
    if (!isObj(b)) return false;
    const ka = Object.keys(a).filter((k) => a[k] !== undefined);
    const kb = Object.keys(b).filter((k) => b[k] !== undefined);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!deepEqual(a[k], b[k])) return false;
    return true;
  }
  return false;
}

export function merge3(base: Json, ours: Json, theirs: Json): Json {
  if (deepEqual(ours, theirs)) return ours;
  if (deepEqual(ours, base)) return theirs;
  if (deepEqual(theirs, base)) return ours;

  if (isObj(ours) && isObj(theirs) && (base === undefined || isObj(base))) {
    return mergeObjects((base as Obj) ?? {}, ours, theirs);
  }
  if (Array.isArray(ours) && Array.isArray(theirs) && (base === undefined || Array.isArray(base))) {
    const b = (base as Json[]) ?? [];
    if (hasIds(ours) && hasIds(theirs) && hasIds(b)) return mergeById(b, ours, theirs);
    if ([...b, ...ours, ...theirs].every((v) => v === null || typeof v !== 'object')) return mergeSets(b, ours, theirs);
  }
  // Both changed the same value in different ways: the later edit (ours) wins.
  return ours;
}

function mergeObjects(base: Obj, ours: Obj, theirs: Obj): Obj {
  const out: Obj = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
    const v = merge3(base[k], ours[k], theirs[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

const hasIds = (list: Json[]) => {
  const seen = new Set<string>();
  for (const v of list) {
    if (!isObj(v) || typeof v.id !== 'string' || seen.has(v.id)) return false;
    seen.add(v.id);
  }
  return true;
};

const ids = (list: Json[]) => list.map((v) => (v as Obj).id as string);

function mergeById(base: Json[], ours: Json[], theirs: Json[]): Json[] {
  const b = new Map(base.map((v) => [(v as Obj).id as string, v]));
  const o = new Map(ours.map((v) => [(v as Obj).id as string, v]));
  const t = new Map(theirs.map((v) => [(v as Obj).id as string, v]));

  const kept = new Map<string, Json>();
  for (const id of new Set([...t.keys(), ...o.keys()])) {
    const [bv, ov, tv] = [b.get(id), o.get(id), t.get(id)];
    if (ov !== undefined && tv !== undefined) kept.set(id, merge3(bv, ov, tv));
    else if (ov !== undefined) {
      // Missing online: added by us, or deleted by them. A deletion wins unless we changed it.
      if (bv === undefined || !deepEqual(bv, ov)) kept.set(id, ov);
    } else if (tv !== undefined) {
      if (bv === undefined || !deepEqual(bv, tv)) kept.set(id, tv);
    }
  }

  // Order: whoever reordered the items they share with the base decides it.
  const common = (list: string[]) => list.filter((id) => b.has(id));
  const weReordered = !deepEqual(common(ids(ours)), common(ids(base))) && deepEqual(common(ids(theirs)), common(ids(base)));
  const [main, other] = weReordered ? [ids(ours), ids(theirs)] : [ids(theirs), ids(ours)];
  const order = main.filter((id) => kept.has(id));
  // Items only the other side has go after the item they followed there
  // (and after anything the main side added in the same spot).
  const inOther = new Set(other);
  for (let i = 0; i < other.length; i++) {
    const id = other[i];
    if (!kept.has(id) || order.includes(id)) continue;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const p = order.indexOf(other[j]);
      if (p >= 0) {
        at = p + 1;
        break;
      }
    }
    while (at < order.length && !inOther.has(order[at])) at++;
    order.splice(at, 0, id);
  }
  return order.map((id) => kept.get(id));
}

function mergeSets(base: Json[], ours: Json[], theirs: Json[]): Json[] {
  const removed = new Set([...base.filter((v) => !ours.includes(v)), ...base.filter((v) => !theirs.includes(v))]);
  const out: Json[] = [];
  for (const v of [...theirs, ...ours]) if (!removed.has(v) && !out.includes(v)) out.push(v);
  return out;
}
