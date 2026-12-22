import { useState } from 'preact/hooks';
import type { Bag, BagAllowance, BagKind, Trip } from '../../model/schema';
import { newId } from '../../model/util';
import { addAttachment, deleteAttachment, updateTrip } from '../../db/trips';
import { db } from '../../db/db';
import { confirmDialog, toast } from '../../ui/dialogs';
import { pickFile } from '../../ui/files';
import { resizeImage } from '../../ui/image';
import { useAttachmentUrl } from '../../ui/useBlobUrl';
import { openViewer } from '../../ui/Viewer';
import {
  BAG_KINDS, BAG_LABEL, bookingText, checkBags, describeAllowance, isFlight, parseAllowance, roomLeft, type FoundAllowance,
} from '../../logic/luggage';
import { bagContents, tidyBags } from '../../logic/packing';

const save = (tripId: string, fn: (t: Trip) => void) => updateTrip(tripId, (t) => { fn(t); });

/** Bags and their weights, checked against the airline's allowance. */
export function Luggage({ trip, who }: { trip: Trip; who: string }) {
  const people = who ? trip.travellers.filter((p) => p.id === who) : trip.travellers;
  const checks = people.map((p) => ({ p, c: checkBags(trip, p.id) }));
  const problems = checks.flatMap(({ c }) => c.flatMap((k) => k.problems)).length;
  const bags = trip.packing.bags.filter((b) => people.some((p) => p.id === b.travellerId));

  return (
    <details class="pk-cat pk-luggage">
      <summary>
        🧳 Luggage
        <span class={`n${problems ? ' over' : bags.length ? ' full' : ''}`}>
          {problems ? `${problems} over` : bags.length ? `${bags.length} bag${bags.length === 1 ? '' : 's'}` : 'add bags'}
        </span>
      </summary>
      <Allowances trip={trip} />
      {checks.map(({ p, c }) => (
        <PersonBags key={p.id} trip={trip} tid={p.id} name={trip.travellers.length > 1 ? p.name : ''} checks={c} />
      ))}
    </details>
  );
}

function PersonBags({ trip, tid, name, checks }: { trip: Trip; tid: string; name: string; checks: ReturnType<typeof checkBags> }) {
  const mine = trip.packing.bags.filter((b) => b.travellerId === tid);
  const add = (kind: BagKind) =>
    save(trip.id, (t) => { t.packing.bags.push({ id: newId('bag'), name: '', travellerId: tid, kind, weightKg: null, photoId: '', tracker: false }); });
  const problems = checks.flatMap((c) => c.problems);
  return (
    <div class="lg-person">
      {name && <h4>{name}</h4>}
      {mine.length > 0 && (
        <ul class="lg-bags">
          {mine.map((b) => <BagRow key={b.id} trip={trip} b={b} />)}
        </ul>
      )}
      {problems.length > 0 ? (
        <ul class="lg-warn" role="alert">{problems.map((p) => <li key={p}>⚠️ {p}</li>)}</ul>
      ) : (
        mine.length > 0 && checks.some((c) => c.allowance) && !mine.some((b) => b.weightKg === null) && <p class="lg-ok">✓ Within the allowance</p>
      )}
      <div class="lg-addbag">
        <span>Add:</span>
        {BAG_KINDS.map((k) => (
          <button key={k} type="button" class="btn" onClick={() => add(k)}>+ {BAG_LABEL[k]}</button>
        ))}
      </div>
    </div>
  );
}

function BagRow({ trip, b }: { trip: Trip; b: Bag }) {
  const [w, setW] = useState(b.weightKg === null ? '' : String(b.weightKg));
  const left = roomLeft(trip, b);
  const patch = (p: Partial<Bag>) => save(trip.id, (t) => { t.packing.bags = t.packing.bags.map((x) => (x.id === b.id ? { ...x, ...p } : x)); });
  const commitWeight = (v: string) => {
    const n = parseFloat(v.replace(',', '.'));
    const kg = v.trim() === '' || !Number.isFinite(n) || n < 0 || n >= 200 ? null : Math.round(n * 10) / 10;
    if (kg !== b.weightKg) void patch({ weightKg: kg });
  };
  const label = b.name || BAG_LABEL[b.kind];
  const photoUrl = useAttachmentUrl(b.photoId || null);
  const inside = bagContents(trip, b);
  const packedIn = inside.filter((x) => x.packed).length;

  const addPhoto = async () => {
    const f = await pickFile('image/*');
    if (!f) return;
    try {
      const a = await addAttachment(trip.id, await resizeImage(f, 1400), `${label}.jpg`);
      const old = b.photoId;
      await patch({ photoId: a.id });
      if (old) await deleteAttachment(old);
      toast('Photo saved');
    } catch {
      toast('Couldn’t save that photo');
    }
  };
  const removePhoto = async () => {
    const old = b.photoId;
    await patch({ photoId: '' });
    if (old) await deleteAttachment(old);
  };
  const removeBag = async () => {
    if (!(await confirmDialog(`Remove ${label}?`, <p>Its weight{b.photoId ? ' and photo' : ''} will be removed too.</p>, 'Remove', true))) return;
    await save(trip.id, (t) => {
      t.packing.bags = t.packing.bags.filter((x) => x.id !== b.id);
      // Items that were in it go back to "no bag yet".
      const left = new Set(t.packing.bags.map((x) => x.id));
      t.packing.items = t.packing.items.map((k) => tidyBags(k, left));
    });
    if (b.photoId) await deleteAttachment(b.photoId);
  };

  return (
    <li class="lg-bag">
      {photoUrl ? (
        <button type="button" class="lg-photo" aria-label={`Show photo of ${label}`} onClick={() => openViewer([{ id: b.photoId, name: label }], 0, label)}>
          <img src={photoUrl} alt="" />
        </button>
      ) : (
        <button type="button" class="lg-photo empty" aria-label={`Add a photo of ${label}`} onClick={addPhoto}>📷<small>Photo</small></button>
      )}
      <div class="lg-main">
        <input type="text" class="lg-name" value={b.name} placeholder={`${BAG_LABEL[b.kind]}, e.g. Blue suitcase`} aria-label="Bag name" maxLength={60}
          onChange={(e) => patch({ name: e.currentTarget.value.trim() })} />
        <select aria-label={`${label}: type`} value={b.kind} onChange={(e) => patch({ kind: e.currentTarget.value as BagKind })}>
          {BAG_KINDS.map((k) => <option key={k} value={k}>{BAG_LABEL[k]}</option>)}
        </select>
      </div>
      <div class="lg-weight">
        <input type="text" inputMode="decimal" value={w} placeholder="0.0" aria-label={`${label}: weight in kg`}
          onInput={(e) => setW(e.currentTarget.value)} onChange={(e) => commitWeight(e.currentTarget.value)} />
        <span>kg</span>
        {left !== null && <small class={left < 0 ? 'over' : ''}>{left < 0 ? `${-left} kg over` : `${left} kg left`}</small>}
      </div>
      <div class="lg-extra">
        <label class={`pk-tick${b.tracker ? ' on' : ''}`}>
          <input type="checkbox" checked={b.tracker} onChange={(e) => patch({ tracker: e.currentTarget.checked })} />
          📍 AirTag / tracker inside
        </label>
        {b.photoId && (
          <>
            <button type="button" class="link" onClick={addPhoto}>Change photo</button>
            <button type="button" class="link" onClick={removePhoto}>Remove photo</button>
          </>
        )}
        <button type="button" class="link danger-link" onClick={removeBag}>Remove bag</button>
      </div>
      {inside.length > 0 && (
        <details class="lg-inside">
          <summary>
            Inside: {inside.length} item{inside.length === 1 ? '' : 's'} · {packedIn === inside.length ? 'all packed' : `${packedIn} packed`}
          </summary>
          <ul>
            {inside.map((x) => (
              <li key={x.id} class={x.packed ? 'packed' : ''}>
                <span aria-hidden="true">{x.packed ? '✓' : '○'}</span> {x.name}
                {!x.packed && <small> not packed yet</small>}
                {x.packed && <span class="sr-only"> (packed)</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

type Mode = '' | 'flight' | 'hand';

function Allowances({ trip }: { trip: Trip }) {
  const [mode, setMode] = useState<Mode>('');
  const [found, setFound] = useState<{ items: FoundAllowance[]; bookingId: string; from: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const flights = trip.bookings.filter(isFlight);
  const list = trip.packing.allowances;
  const whoName = (id: string) => (id ? trip.travellers.find((t) => t.id === id)?.name ?? '' : trip.travellers.length > 1 ? 'Each person' : '');

  const show = (text: string, bookingId: string, from: string, note = '') => {
    const items = parseAllowance(text);
    if (items.length) {
      setFound({ items, bookingId, from });
      setMsg('');
    } else {
      setFound(null);
      setMsg(`No baggage allowance found in ${from}.${note} Use Enter manually instead.`);
    }
  };

  const readBooking = async (bid: string) => {
    const b = trip.bookings.find((x) => x.id === bid);
    if (!b) return;
    setBusy(true);
    let text = bookingText(b);
    let photos = 0;
    try {
      for (const aid of b.attachmentIds) {
        const a = await db.attachments.get(aid);
        if (!a) continue;
        if (a.type === 'application/pdf' || a.name.toLowerCase().endsWith('.pdf')) text += '\n' + (await pdfText(a.blob));
        else photos++;
      }
    } catch {
      toast('Couldn’t read the ticket PDF');
    }
    setBusy(false);
    show(text, b.id, `“${b.title}”`, photos ? ' Photos of tickets can’t be read, only PDFs and the booking’s text.' : '');
  };
  const readFile = async (f: File) => {
    setBusy(true);
    try {
      show(await pdfText(f), '', f.name);
    } catch {
      setMsg('That file couldn’t be read. Use a PDF ticket, or Enter manually.');
    }
    setBusy(false);
  };

  const use = async (forId: string) => {
    if (!found) return;
    await save(trip.id, (t) => {
      for (const f of found.items) {
        t.packing.allowances = t.packing.allowances.filter((a) => !(a.kind === f.kind && a.travellerId === forId));
        t.packing.allowances.push({ id: newId('al'), travellerId: forId, kind: f.kind, pieces: f.pieces, kg: f.kg, bookingId: found.bookingId });
      }
    });
    setFound(null);
    setMode('');
    toast('Allowance saved');
  };

  return (
    <div class="lg-allow">
      <h4>Baggage allowance</h4>
      {list.length ? (
        <ul class="lg-allowlist">
          {list.map((a) => <AllowanceRow key={a.id} trip={trip} a={a} who={whoName(a.travellerId)} />)}
        </ul>
      ) : (
        <p class="hint">Add what your airline allows, to see if your bags are within it.</p>
      )}

      <div class="lg-addbag">
        {flights.length > 0 && <button type="button" class="btn" aria-pressed={mode === 'flight'} onClick={() => setMode(mode === 'flight' ? '' : 'flight')}>✈️ From a flight booking</button>}
        <label class="btn lg-file">
          📄 From a ticket PDF
          <input type="file" accept="application/pdf,.pdf" onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) void readFile(f); e.currentTarget.value = ''; }} />
        </label>
        <button type="button" class="btn" aria-pressed={mode === 'hand'} onClick={() => setMode(mode === 'hand' ? '' : 'hand')}>✏️ Enter manually</button>
      </div>

      {mode === 'flight' && (
        <div class="lg-pick">
          {flights.map((b) => (
            <button key={b.id} type="button" class="btn" disabled={busy} onClick={() => readBooking(b.id)}>{b.title}</button>
          ))}
          <p class="hint">Reads the booking’s details and any PDF ticket attached to it, on this phone.</p>
        </div>
      )}
      {mode === 'hand' && (
        <>
          <AllowanceForm trip={trip} onDone={() => setMode('')} />
          <details class="lg-pastebox">
            <summary>Or paste the baggage text from your e-ticket or email</summary>
            <PasteBox onRead={(t) => show(t, '', 'that text')} />
          </details>
        </>
      )}
      {busy && <p class="hint" role="status">Reading the ticket…</p>}
      {msg && <p class="hint" role="status">{msg}</p>}
      {found && <FoundBox trip={trip} found={found} onUse={use} onCancel={() => setFound(null)} />}
    </div>
  );
}

async function pdfText(blob: Blob) {
  const m = await import('../../ui/ticketText');
  return m.pdfText(blob);
}

function PasteBox({ onRead }: { onRead: (t: string) => void }) {
  const [t, setT] = useState('');
  return (
    <div class="field lg-paste">
      <label class="sr-only" for="lg-paste">Ticket text</label>
      <textarea id="lg-paste" rows={3} value={t} placeholder="e.g. Baggage allowance: 1 x 23kg. Cabin: 1 piece, 7 kg" onInput={(e) => setT(e.currentTarget.value)} />
      <button type="button" class="ghost" disabled={!t.trim()} onClick={() => onRead(t)}>Find the allowance</button>
    </div>
  );
}

function FoundBox({ trip, found, onUse, onCancel }: { trip: Trip; found: { items: FoundAllowance[]; from: string }; onUse: (forId: string) => void; onCancel: () => void }) {
  const [forId, setForId] = useState('');
  return (
    <div class="lg-found" role="status">
      <p><b>Found in {found.from}:</b></p>
      <ul>{found.items.map((f) => <li key={f.kind}>{BAG_LABEL[f.kind]}: {describeAllowance(f)}</li>)}</ul>
      {trip.travellers.length > 1 && (
        <div class="field">
          <label for="lg-for">For</label>
          <select id="lg-for" value={forId} onChange={(e) => setForId(e.currentTarget.value)}>
            <option value="">Each person</option>
            {trip.travellers.map((p) => <option key={p.id} value={p.id}>{p.name} only</option>)}
          </select>
        </div>
      )}
      <div class="btnrow">
        <button type="button" class="primary" onClick={() => onUse(forId)}>Use this</button>
        <button type="button" class="ghost" onClick={onCancel}>Cancel</button>
      </div>
      <p class="hint">Check it against your ticket. Allowances differ by fare and airline.</p>
    </div>
  );
}

function AllowanceRow({ trip, a, who }: { trip: Trip; a: BagAllowance; who: string }) {
  const [editing, setEditing] = useState(false);
  const from = a.bookingId ? trip.bookings.find((b) => b.id === a.bookingId)?.title : '';
  if (editing) return <li><AllowanceForm trip={trip} a={a} onDone={() => setEditing(false)} /></li>;
  return (
    <li>
      <div class="t">
        <b>{BAG_LABEL[a.kind]}: {describeAllowance(a)}</b>
        <small>{[who, from && `from ${from}`].filter(Boolean).join(' · ')}</small>
      </div>
      <button type="button" class="btn iconish" aria-label={`Edit ${BAG_LABEL[a.kind]} allowance`} onClick={() => setEditing(true)}>✎</button>
      <button type="button" class="btn iconish" aria-label={`Remove ${BAG_LABEL[a.kind]} allowance`}
        onClick={() => save(trip.id, (t) => { t.packing.allowances = t.packing.allowances.filter((x) => x.id !== a.id); })}>×</button>
    </li>
  );
}

function AllowanceForm({ trip, a, onDone }: { trip: Trip; a?: BagAllowance; onDone: () => void }) {
  const [kind, setKind] = useState<BagKind>(a?.kind ?? 'checked');
  const [pieces, setPieces] = useState(String(a?.pieces ?? 1));
  const [kg, setKg] = useState(a?.kg != null ? String(a.kg) : '');
  const [forId, setForId] = useState(a?.travellerId ?? '');
  const [err, setErr] = useState('');
  const id = a?.id ?? 'new';
  const submit = async (e: Event) => {
    e.preventDefault();
    const n = kg.trim() ? parseFloat(kg.replace(',', '.')) : null;
    if (n !== null && (!Number.isFinite(n) || n <= 0 || n >= 200)) return setErr('Enter the weight in kg, e.g. 23.');
    const p = +pieces;
    if (p === 0 && n === null) return setErr('With no bag limit, enter the total weight.');
    await save(trip.id, (t) => {
      const next: BagAllowance = { id: a?.id ?? newId('al'), travellerId: forId, kind, pieces: p, kg: n, bookingId: a?.bookingId ?? '' };
      // One allowance per kind and person: a new one replaces the old.
      t.packing.allowances = t.packing.allowances.filter((x) => x.id !== next.id && !(x.kind === kind && x.travellerId === forId));
      t.packing.allowances.push(next);
    });
    toast('Allowance saved');
    onDone();
  };
  return (
    <form class="editor lg-form" onSubmit={submit} noValidate>
      <div class="row2">
        <div class="field">
          <label for={`al-k-${id}`}>Type</label>
          <select id={`al-k-${id}`} value={kind} onChange={(e) => setKind(e.currentTarget.value as BagKind)}>
            {BAG_KINDS.map((k) => <option key={k} value={k}>{BAG_LABEL[k]}</option>)}
          </select>
        </div>
        <div class="field">
          <label for={`al-p-${id}`}>Bags allowed</label>
          <select id={`al-p-${id}`} value={pieces} onChange={(e) => setPieces(e.currentTarget.value)}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
            <option value="0">Any number (weight is the total)</option>
          </select>
        </div>
      </div>
      <div class="row2">
        <div class="field">
          <label for={`al-w-${id}`}>{pieces === '0' ? 'Total kg' : 'kg per bag'}</label>
          <input id={`al-w-${id}`} type="text" inputMode="decimal" value={kg} placeholder={kind === 'checked' ? '23' : '7'} onInput={(e) => setKg(e.currentTarget.value)} />
        </div>
        {trip.travellers.length > 1 && (
          <div class="field">
            <label for={`al-f-${id}`}>For</label>
            <select id={`al-f-${id}`} value={forId} onChange={(e) => setForId(e.currentTarget.value)}>
              <option value="">Each person</option>
              {trip.travellers.map((p) => <option key={p.id} value={p.id}>{p.name} only</option>)}
            </select>
          </div>
        )}
      </div>
      <p class="err" role="alert">{err}</p>
      <div class="btnrow">
        <button class="primary" type="submit">Save</button>
        <button class="ghost" type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
