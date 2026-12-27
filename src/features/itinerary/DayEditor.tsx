import { useLayoutEffect, useState } from 'preact/hooks';
import type { Area, Day, GeoPin, InfoBox, Leg, LinkItem, Place, Stop, TravelMode, Trip } from '../../model/schema';
import { fmtDate, newId, safeUrl } from '../../model/util';
import { updateTrip } from '../../db/trips';
import { mergeDay } from '../../logic/formMerge';
import { confirmDialog, toast } from '../../ui/dialogs';
import { coordsFromText, placePin } from '../../logic/places';
import { geoAfterLink, nameFromShare, shareHint, tidyMapText } from '../../logic/stopLink';
import { keepLinkPin, locateAndOffer, needsLookup, pinFromText, stopQuery, type ShareHints } from './locate';
import { askForPin } from '../../ui/pins';
import { MapLinkField } from '../../ui/MapLinkField';
import { blankLeg, dayEnds, endsAtHotel, hotelStop, sortOrderByTime } from '../../logic/stops';
import { LegPicker, LegSummary } from './LegPicker';
import { KINDS, kindFromText, legKind } from '../../logic/transport';
import { TimeField } from './QuickStop';
import { PlaceBox } from './PlaceBox';

const blankStop = (): Stop => ({ id: newId('s'), time: '', name: '', mapQuery: '', notes: '', geo: null });

type Where = { mapQuery: string; geo: GeoPin | null };

interface Row { stop: Stop; leg: Leg; howText: string }

const MODES: [TravelMode, string][] = [
  ['', 'No directions link'],
  ['walking', 'Walking'],
  ['transit', 'Public transport'],
  ['driving', 'Driving or taxi'],
  ['bicycling', 'Cycling'],
];

/** `onDirty` hears whether the form holds anything not saved yet. */
export function DayEditor({ trip, day, slot, date, onDone, onDirty }: { trip: Trip; day: Day; slot: number; date: string; onDone: () => void; onDirty: (dirty: boolean) => void }) {
  // The day as it was when the form opened, to tell my changes from others' on saving.
  const [opened] = useState(day);
  const [f, setF] = useState({
    title: day.title, base: day.base, stay: day.stay, plan: day.plan,
    international: day.international, local: day.local,
    tips: day.tips.join('\n'),
  });
  const [areaIds, setAreaIds] = useState(day.areaIds);
  const [newAreas, setNewAreas] = useState<Area[]>([]);
  const [areaText, setAreaText] = useState('');
  const [rows, setRows] = useState<Row[]>(() =>
    day.stops.map((s, i) => {
      const leg = day.legs[i] ?? blankLeg();
      return { stop: { ...s }, leg: { ...leg }, howText: leg.how.join('\n') };
    }),
  );
  const [links, setLinks] = useState<LinkItem[]>(day.liveLinks.map((l) => ({ ...l })));
  const [boxes, setBoxes] = useState<InfoBox[]>(day.infoBoxes.map((b) => ({ ...b })));
  const [err, setErr] = useState('');
  const [dirty, setDirty] = useState(false);
  const unsaved = dirty || !!areaText.trim();
  useLayoutEffect(() => onDirty(unsaved), [unsaved]);

  const allAreas = [...trip.areas, ...newAreas];
  // The stops are what you edit most: the other sections start folded,
  // except "About the day" on a day that has no title yet.
  const [openAbout] = useState(() => !day.title.trim());
  const tipCount = f.tips.split('\n').filter((x) => x.trim()).length;
  const field = (k: keyof typeof f) => ({
    value: f[k],
    onInput: (e: Event) => { setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value }); setDirty(true); },
  });
  const setRow = (i: number, patch: Partial<Row>) => { setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r))); setDirty(true); };
  const setStop = (i: number, patch: Partial<Stop>) => setRow(i, { stop: { ...rows[i].stop, ...patch } });
  const setLeg = (i: number, patch: Partial<Leg>) => setRow(i, { leg: { ...rows[i].leg, ...patch } });
  // Reordering keeps travel info for pairs of stops that are next to each other;
  // new pairs start blank.
  // Travel info for every pair of stops seen while editing, so moving a stop back restores it.
  const [pairs] = useState(() => new Map<string, { leg: Leg; howText: string }>());
  const reorder = (next: Row[], movedId?: string) => {
    rows.slice(0, -1).forEach((r, k) => {
      if (r.leg.mode || r.leg.duration || r.howText || r.leg.travelMode) pairs.set(r.stop.id + '>' + rows[k + 1].stop.id, { leg: r.leg, howText: r.howText });
    });
    const blank = () => ({ leg: blankLeg(), howText: '' });
    setRows(next.map((r, k) => ({ ...r, ...(k < next.length - 1 ? pairs.get(r.stop.id + '>' + next[k + 1].stop.id) ?? blank() : blank()) })));
    setDirty(true);
    if (movedId) setTimeout(() => document.getElementById('ed-' + movedId)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  };
  const moveTo = (i: number, j: number) => {
    if (j === i || j < 0 || j >= rows.length) return;
    const r = rows.slice();
    const [x] = r.splice(i, 1);
    r.splice(j, 0, x);
    reorder(r, x.stop.id);
  };
  const move = (i: number, dir: -1 | 1) => moveTo(i, i + dir);
  /** Which journey's "How to get there?" is open, by the stop it leaves from. */
  const [legOpen, setLegOpen] = useState<string | null>(null);
  const legHasInfo = (r: Row) => !!(r.leg.mode || r.leg.duration || r.howText || r.leg.travelMode || r.leg.choice || r.leg.shortlist?.length);
  /** By stop: the link and pin a saved place gave it, and the ones it had before. */
  const [picks] = useState(() => new Map<string, { own: Where; ownBase: Where; set: Where }>());
  /** By stop: the link and pin that belong together, to tell a different link from the same one. */
  const [bases] = useState(() => new Map<string, Where>(day.stops.map((s) => [s.id, { mapQuery: s.mapQuery, geo: s.geo }])));
  /** A row added here (or tonight's hotel) starts from what it came with. */
  const baseOf = (s: Stop): Where => {
    if (!bases.has(s.id)) bases.set(s.id, { mapQuery: s.mapQuery, geo: s.geo });
    return bases.get(s.id)!;
  };
  /** By stop: the name last filled in from a pasted share. */
  const [filled] = useState(() => new Map<string, string>());
  /** Set a stop's pin (or take it off), with the link it has now. */
  const setGeo = (i: number, geo: GeoPin | null) => {
    bases.set(rows[i].stop.id, { mapQuery: rows[i].stop.mapQuery, geo });
    setStop(i, { geo });
  };
  /** A pasted share fills in the name, unless it was typed by hand; another link drops the old place's pin. */
  const changeLink = (i: number, mapQuery: string) => {
    const s = rows[i].stop;
    const name = nameFromShare(s.name, filled.get(s.id) ?? '', mapQuery);
    if (name) filled.set(s.id, name);
    setStop(i, { mapQuery, name: name || s.name, geo: geoAfterLink(baseOf(s), mapQuery) });
  };
  const addPin = async (i: number) => {
    const s = rows[i].stop;
    const name = s.name.trim() || 'this stop';
    const c = await askForPin(name, pinSearch(name));
    if (c) setGeo(i, { ...c, query: stopQuery(s), manual: true });
  };
  const pinSearch = (name: string) => (f.base && !name.toLowerCase().includes(f.base.toLowerCase()) ? `${name}, ${f.base}` : name);
  /**
   * Typing a stop's name; picking a saved place brings its map link and pin
   * along, in place of the old ones. Typing on ("MAAT museum" → "MAAT museum
   * shop"), or back to the stop's old name, puts its own back.
   */
  const typeName = (i: number, name: string, chosen?: Place) => {
    const s = rows[i].stop;
    const p = chosen ?? trip.places.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (p && !chosen && p.name === s.name) return setStop(i, { name });
    const pick = picks.get(s.id);
    const undo = pick && s.mapQuery === pick.set.mapQuery && s.geo === pick.set.geo ? pick : null;
    const own: Where = undo ? undo.own : { mapQuery: s.mapQuery, geo: s.geo };
    const ownBase = undo ? undo.ownBase : baseOf(s);
    const old = opened.stops.find((x) => x.id === s.id);
    if (!p || (!chosen && p.name === old?.name)) {
      picks.delete(s.id);
      // Only undoing a pick changes what belongs together; plain typing doesn't.
      if (undo) bases.set(s.id, ownBase);
      return setStop(i, { name, ...own });
    }
    // A new stop keeps a link or pin you already gave it.
    const set: Where = old ? { mapQuery: p.url, geo: placePin(p) } : { mapQuery: own.mapQuery || p.url, geo: own.geo ?? placePin(p) };
    picks.set(s.id, { own, ownBase, set });
    bases.set(s.id, set);
    setStop(i, { name: p.name, ...set });
  };
  // A day starts at last night's hotel and ends at tonight's, so the first
  // stop brings them along, and later stops go before the last one.
  const ends = dayEnds(trip, day.id, f.stay);
  const addRow = () => {
    const row = (stop: Stop): Row => ({ stop, leg: blankLeg(), howText: '' });
    const fresh = row(blankStop());
    if (!rows.length) {
      setRows([...(ends.start ? [row(hotelStop(trip, ends.start))] : []), fresh, ...(ends.end ? [row(hotelStop(trip, ends.end))] : [])]);
      setDirty(true);
    } else if (endsAtHotel(rows.map((r) => r.stop), f.stay)) {
      reorder([...rows.slice(0, -1), fresh, rows[rows.length - 1]], fresh.stop.id);
      return;
    } else {
      setRows([...rows, fresh]);
      setDirty(true);
    }
    setTimeout(() => document.getElementById('ed-' + fresh.stop.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  };
  const timedOrder = sortOrderByTime(rows, (r) => r.stop.time);
  const canSort = timedOrder.some((r, k) => r !== rows[k]);

  const addArea = () => {
    const name = areaText.trim();
    if (!name) return;
    const existing = allAreas.find((a) => a.name.toLowerCase() === name.toLowerCase());
    const a = existing ?? { id: newId('a'), name, keywords: [name.toLowerCase()] };
    if (!existing) setNewAreas([...newAreas, a]);
    if (!areaIds.includes(a.id)) setAreaIds([...areaIds, a.id]);
    setAreaText('');
    setDirty(true);
  };

  const save = async (e: Event) => {
    e.preventDefault();
    const stops = rows.filter((r) => r.stop.name.trim());
    if (rows.some((r) => !r.stop.name.trim() && (r.stop.time || r.stop.notes || r.stop.mapQuery.trim() || r.stop.geo))) {
      return setErr('Every stop needs a place name. Remove empty stops or give them a name.');
    }
    const badLink = links.find((l) => (l.url.trim() || l.label.trim()) && !safeUrl(l.url));
    if (badLink) return setErr('Links must start with https:// or http://');
    const next: Day = {
      ...opened,
      title: f.title.trim(),
      base: f.base.trim(),
      stay: f.stay.trim(),
      plan: f.plan.trim(),
      international: f.international.trim(),
      local: f.local.trim(),
      areaIds,
      stops: stops.map((r) => {
        const old = opened.stops.find((x) => x.id === r.stop.id);
        const was = old?.mapQuery;
        const s = { ...r.stop, name: r.stop.name.trim(), mapQuery: r.stop.mapQuery === was ? was : tidyMapText(r.stop.mapQuery) };
        // A pasted link with a location pins the stop.
        const linked = pinFromText(s);
        if (linked) return { ...s, geo: linked };
        // The link that pinned it was removed: look it up by name instead.
        if (old && s.geo === old.geo && coordsFromText(old.mapQuery)) return { ...s, geo: null };
        return keepLinkPin(s, old);
      }),
      legs: stops.slice(0, -1).map((r) => ({ ...r.leg, how: r.howText.split('\n').map((x) => x.trim()).filter(Boolean) })),
      tips: f.tips.split('\n').map((x) => x.trim()).filter(Boolean),
      liveLinks: links.filter((l) => safeUrl(l.url)).map((l) => ({ label: l.label.trim() || l.url, url: safeUrl(l.url) })),
      infoBoxes: boxes.filter((b) => b.title.trim() || b.body.trim()),
    };
    // By the day that was opened: the days may have been swapped meanwhile.
    let found = false;
    await updateTrip(trip.id, (t) => {
      found = t.days.some((d) => d.id === opened.id);
      if (!found) return;
      t.areas.push(...newAreas.filter((a) => !t.areas.some((x) => x.id === a.id)));
      t.days = t.days.map((d) => (d.id === opened.id ? mergeDay(opened, next, d) : d));
    });
    if (!found) return setErr('Not saved: this day was removed from the trip while you were editing.');
    toast('Day saved');
    onDone();
    // Put new or renamed stops on the map in the background.
    const hints: ShareHints = Object.fromEntries(stops.map((r) => [r.stop.id, shareHint(r.stop.mapQuery)]));
    if (next.stops.some(needsLookup)) locateAndOffer(trip.id, opened.id, hints);
  };

  const cancel = async () => {
    if (dirty && !(await confirmDialog('Discard changes?', <p>Your edits to this day haven’t been saved.</p>, 'Discard', true))) return;
    onDone();
  };

  return (
    <form class="editor" onSubmit={save} noValidate>
      <div class="dayhead">
        <div>
          <h2>Edit Day {slot + 1}</h2>
          <div class="meta">{fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        </div>
      </div>

      <details class="de-sec" open={openAbout}>
        <summary>About the day {f.title && <small>{f.title}</small>}</summary>
        <div class="field"><label for="de-title">Title</label><input id="de-title" type="text" placeholder="e.g. Sintra day trip" {...field('title')} /></div>
        <div class="row2">
          <div class="field"><label for="de-base">Base (city)</label><input id="de-base" type="text" placeholder="e.g. Lisbon" {...field('base')} /></div>
          <div class="field"><label for="de-stay">Staying at</label><input id="de-stay" type="text" placeholder="Hotel name" {...field('stay')} /></div>
        </div>
        <div class="field"><label for="de-plan">Plan in one line</label><input id="de-plan" type="text" placeholder="Shown in the overview table" {...field('plan')} /></div>
        <div class="row2">
          <div class="field"><label for="de-intl">International travel</label><input id="de-intl" type="text" placeholder="e.g. TP1350 Lisbon → Porto" {...field('international')} /></div>
          <div class="field"><label for="de-local">Local travel</label><input id="de-local" type="text" placeholder="e.g. Train to Sintra" {...field('local')} /></div>
        </div>
        <div class="field">
          <span class="lbl" id="de-areas">Areas you’ll be in</span>
          <div class="chips" role="group" aria-labelledby="de-areas">
            {allAreas.map((a) => (
              <label class="chip" key={a.id}>
                <input
                  type="checkbox"
                  checked={areaIds.includes(a.id)}
                  onChange={(e) => {
                    setAreaIds(e.currentTarget.checked ? [...areaIds, a.id] : areaIds.filter((x) => x !== a.id));
                    setDirty(true);
                  }}
                />
                {a.name}
              </label>
            ))}
          </div>
          <div class="addrow">
            <input type="text" value={areaText} placeholder="e.g. Tokyo: Shibuya, or Nara" aria-label="New area name" onInput={(e) => setAreaText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addArea(); } }} />
            <button type="button" class="ghost" onClick={addArea}>Add area</button>
          </div>
          <p class="hint">Saved places and shopping in these areas show up on this day.</p>
        </div>
      </details>

      <fieldset class="ed-stops">
        <legend>Stops</legend>
        {canSort && (
          <p class="hint">
            The stops aren’t in time order.{' '}
            <button type="button" class="link" onClick={() => reorder(timedOrder)}>Sort by time</button>
          </p>
        )}
        {rows.map((r, i) => (
          <div key={r.stop.id} id={'ed-' + r.stop.id}>
            <div class="ed-stop">
              {/* Stays at the top of the screen while you scroll through this stop. */}
              <h3 class="ed-title">{i + 1}. {r.stop.name.trim() || 'New stop'}</h3>
                <div class="ed-move">
                  {rows.length > 2 && (
                    <select class="moveto" aria-label={`Move stop ${i + 1} to position`} value={i} onChange={(e) => moveTo(i, Number(e.currentTarget.value))}>
                      {rows.map((_, k) => (
                        <option key={k} value={k}>
                          {k === i ? 'Move…' : `${k < i ? 'Before' : 'After'} ${k + 1}. ${rows[k].stop.name || 'stop ' + (k + 1)}`.slice(0, 48)}
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="button" class="iconbtn" aria-label={`Move stop ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" class="iconbtn" aria-label={`Move stop ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" class="iconbtn" aria-label={`Remove stop ${i + 1}`} onClick={() => reorder(rows.filter((_, k) => k !== i))}>×</button>
                </div>
              <div class={`grid3${r.stop.time.trim().length > 5 ? ' long' : ''}`}>
                <div class="field"><label for={`st-t-${i}`}>Time</label><TimeField id={`st-t-${i}`} value={r.stop.time} onChange={(v) => setStop(i, { time: v })} /></div>
                <PlaceBox trip={trip} areaIds={areaIds} id={`st-n-${i}`} value={r.stop.name} own={opened.stops.find((x) => x.id === r.stop.id)?.name} onType={(v) => typeName(i, v)} onPick={(p) => typeName(i, p.name, p)} />
              </div>
              <MapLinkField
                id={`st-q-${i}`}
                value={r.stop.mapQuery}
                name={r.stop.name}
                search={r.stop.name.trim() && pinSearch(r.stop.name.trim())}
                pin={null}
                pinned={!!r.stop.geo && !needsLookup(keepLinkPin(r.stop, opened.stops.find((x) => x.id === r.stop.id)))}
                hint={<>Optional. Without a link it’s looked up by name when you save. <button type="button" class="link" onClick={() => addPin(i)}>Add the pin yourself</button></>}
                onInput={(v) => changeLink(i, v)}
                onPin={(c) => setGeo(i, c && { ...c, query: stopQuery(r.stop), manual: true })}
                onForget={() => setGeo(i, null)}
              />
              <div class="field"><label for={`st-x-${i}`}>Notes</label><textarea id={`st-x-${i}`} rows={2} value={r.stop.notes} onInput={(e) => setStop(i, { notes: e.currentTarget.value })} /></div>
            </div>
            {i < rows.length - 1 && (!!(r.stop.name.trim() && rows[i + 1].stop.name.trim()) || legHasInfo(r)) && (
              <div class="ed-leg">
                {/* Same as on the day page: tap "How to get there?" to choose or shortlist. */}
                {r.stop.name.trim() && rows[i + 1].stop.name.trim() && (
                  legOpen === r.stop.id ? (
                    <LegPicker from={r.stop} to={rows[i + 1].stop} leg={r.leg} onChange={(leg) => setLeg(i, leg)} onClose={() => setLegOpen(null)} />
                  ) : (
                    <button type="button" class="lp-open" onClick={() => setLegOpen(r.stop.id)} aria-label={`Ways to get to ${rows[i + 1].stop.name}`}>
                      {r.leg.choice || r.leg.mode || r.leg.duration ? (
                        <>
                          {legKind(r.leg) && <span aria-hidden="true">{KINDS[legKind(r.leg) || 'walk'].icon}</span>}
                          {(r.leg.mode || r.leg.choice) && <b>{r.leg.mode || KINDS[r.leg.choice || 'walk'].label}</b>}
                          {r.leg.duration && <span>{r.leg.duration}</span>}
                          <span class="lp-label">· Change</span>
                        </>
                      ) : (
                        <LegSummary from={r.stop} to={rows[i + 1].stop} leg={r.leg} />
                      )}
                      <span class="lp-more" aria-hidden="true">›</span>
                    </button>
                  )
                )}
                <details>
                <summary>Type the details yourself</summary>
                <div class="row2">
                  <div class="field"><label for={`lg-m-${i}`}>How</label><input id={`lg-m-${i}`} type="text" placeholder="Walk, Train, Bus…" value={r.leg.mode} onInput={(e) => { const v = e.currentTarget.value; const k = kindFromText(v); setLeg(i, k ? { mode: v, choice: k } : { mode: v }); }} /></div>
                  <div class="field"><label for={`lg-d-${i}`}>How long</label><input id={`lg-d-${i}`} type="text" placeholder="~10 min" value={r.leg.duration} onInput={(e) => setLeg(i, { duration: e.currentTarget.value })} /></div>
                </div>
                <div class="field">
                  <label for={`lg-h-${i}`}>Details</label>
                  <textarea id={`lg-h-${i}`} rows={2} value={r.howText} onInput={(e) => setRow(i, { howText: e.currentTarget.value })} />
                  <p class="hint">One option per line. Start a line with “Train: ” or “Bus: ” to show it as a choice.</p>
                </div>
                <div class="field">
                  <label for={`lg-t-${i}`}>Directions link</label>
                  <select id={`lg-t-${i}`} value={r.leg.travelMode} onChange={(e) => setLeg(i, { travelMode: e.currentTarget.value as TravelMode })}>
                    {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                </details>
              </div>
            )}
          </div>
        ))}
        {!rows.length && (ends.start || ends.end) && (
          <p class="hint">Your first stop adds {[ends.start && `last night’s hotel (${ends.start}) as the start`, ends.end && `tonight’s hotel (${ends.end}) as the end`].filter(Boolean).join(' and ')}. Remove them with × if you don’t need them.</p>
        )}
        <button type="button" class="ghost" style="margin-bottom:12px" onClick={addRow}>
          Add stop
        </button>
      </fieldset>

      <details class="de-sec">
        <summary>Tips {tipCount > 0 && <small>{tipCount}</small>}</summary>
        <div class="field">
          <label for="de-tips">Good to know</label>
          <textarea id="de-tips" rows={4} {...field('tips')} />
          <p class="hint">One tip per line.</p>
        </div>
      </details>

      <details class="de-sec">
        <summary>Links to check on the day {links.length > 0 && <small>{links.length}</small>}</summary>
        {links.map((l, i) => (
          <div class="linkrow" key={i}>
            <div><label for={`lk-l-${i}`}>Label</label><input id={`lk-l-${i}`} type="text" placeholder="Weather" value={l.label} onInput={(e) => { setLinks(links.map((x, k) => (k === i ? { ...x, label: e.currentTarget.value } : x))); setDirty(true); }} /></div>
            <div><label for={`lk-u-${i}`}>Link</label><input id={`lk-u-${i}`} type="url" placeholder="https://" value={l.url} onInput={(e) => { setLinks(links.map((x, k) => (k === i ? { ...x, url: e.currentTarget.value } : x))); setDirty(true); }} /></div>
            <button type="button" class="x" aria-label={`Remove link ${l.label || i + 1}`} onClick={() => { setLinks(links.filter((_, k) => k !== i)); setDirty(true); }}>×</button>
          </div>
        ))}
        <div class="btnrow" style="margin-bottom:12px">
          <button type="button" class="ghost" onClick={() => setLinks([...links, { label: '', url: '' }])}>Add link</button>
          {f.base && !links.some((l) => /weather/i.test(l.label)) && (
            <button type="button" class="ghost" onClick={() => { setLinks([...links, { label: `${f.base} weather`, url: 'https://www.google.com/search?q=' + encodeURIComponent(f.base + ' weather') }]); setDirty(true); }}>
              Add {f.base} weather
            </button>
          )}
        </div>
      </details>

      <details class="de-sec">
        <summary>Extra boxes {boxes.length > 0 && <small>{boxes.length}</small>}</summary>
        <p class="hint" style="margin-top:0">For anything else: bus timetables, backup plans, opening hours.</p>
        {boxes.map((b, i) => (
          <div class="ed-stop" key={i}>
            <div class="head"><b>Box {i + 1}</b><button type="button" class="iconbtn" aria-label={`Remove box ${i + 1}`} onClick={() => { setBoxes(boxes.filter((_, k) => k !== i)); setDirty(true); }}>×</button></div>
            <div class="field"><label for={`bx-t-${i}`}>Heading</label><input id={`bx-t-${i}`} type="text" value={b.title} onInput={(e) => { setBoxes(boxes.map((x, k) => (k === i ? { ...x, title: e.currentTarget.value } : x))); setDirty(true); }} /></div>
            <div class="field"><label for={`bx-b-${i}`}>Text</label><textarea id={`bx-b-${i}`} rows={4} value={b.body} onInput={(e) => { setBoxes(boxes.map((x, k) => (k === i ? { ...x, body: e.currentTarget.value } : x))); setDirty(true); }} /></div>
          </div>
        ))}
        <button type="button" class="ghost" style="margin-bottom:12px" onClick={() => setBoxes([...boxes, { title: '', body: '' }])}>Add box</button>
      </details>

      <div class="sticky-save">
        <p class="err" role="alert" style="flex-basis:100%;margin:0">{err}</p>
        <button class="primary" type="submit">Save day</button>
        <button class="ghost" type="button" onClick={cancel}>Cancel</button>
      </div>
    </form>
  );
}
