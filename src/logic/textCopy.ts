import type { LinkItem, Trip } from '../model/schema';
import { fmtDate, safeUrl } from '../model/util';
import { ANY_SEAT, seatLabel } from './bookings';
import { dayViews } from './dayswap';
import { stopUrl } from './itinerary';
import { stayTonight } from './phrases';
import { KINDS } from './transport';

/** "CP (official) https://www.cp.pt/" per line → sources. A bare link gets its site as the label. */
export function parseSources(text: string): LinkItem[] {
  const out: LinkItem[] = [];
  for (const line of text.split('\n')) {
    const url = line.match(/https?:\/\/\S+/i)?.[0];
    const safe = url ? safeUrl(url) : '';
    if (!safe) continue;
    const label = line.replace(url!, '').replace(/[\s:–-]+$/, '').trim() || new URL(safe).hostname.replace(/^www\./, '');
    out.push({ label: label.slice(0, 80), url: safe });
  }
  return out;
}

/**
 * The whole trip as plain text, to keep in Notes or Files: readable on any
 * phone without this app, and without internet.
 */
export function tripToText(trip: Trip): string {
  const out: string[] = [];
  const line = (s = '') => out.push(s);
  const head = (s: string) => { line(); line(s.toUpperCase()); line('='.repeat(Math.min(s.length, 40))); };
  const range = `${fmtDate(trip.startDate, { day: 'numeric', month: 'long' })} – ${fmtDate(trip.endDate, { day: 'numeric', month: 'long', year: 'numeric' })}`;

  line(trip.name);
  if (trip.subtitle) line(trip.subtitle);
  line(range);
  if (trip.travellers.length) line(`Travellers: ${trip.travellers.map((t) => t.name).join(', ')}`);
  line(`Copy made ${new Date().toLocaleString()}`);

  const pb = trip.phrasebook;
  const stay = stayTonight(trip);
  if (pb.emergency.length || pb.emergencyNotes || stay) {
    head('Emergency');
    for (const x of pb.emergency) line(`${x.label}: ${x.number}`);
    if (stay) line(`Staying at: ${stay.name}${stay.address ? `, ${stay.address}` : ''}`);
    if (pb.emergencyNotes) line(pb.emergencyNotes);
  }

  head('Day by day');
  for (const v of dayViews(trip)) {
    const d = v.content;
    line();
    line(`Day ${v.slot + 1} · ${fmtDate(v.date, { weekday: 'short', day: 'numeric', month: 'short' })}${d.title ? ` · ${d.title}` : ''}`);
    if (d.base || d.stay) line([d.base && `Base: ${d.base}`, d.stay && `Stay: ${d.stay}`].filter(Boolean).join(' · '));
    if (d.plan) line(d.plan);
    d.stops.forEach((s, k) => {
      line(`  ${s.time ? s.time.padEnd(6) : '      '}${s.name}`);
      if (s.notes) line(`        ${s.notes}`);
      line(`        ${stopUrl(s)}`);
      const l = d.legs[k];
      const next = d.stops[k + 1];
      if (next && l && (l.mode || l.duration)) line(`        → ${[l.mode, l.duration].filter(Boolean).join(', ')} to ${next.name}`);
      else if (next && l?.shortlist?.length) line(`        → ${l.shortlist.map((x) => KINDS[x].label).join(' or ')} to ${next.name} (not decided)`);
    });
    if (d.tips.length) for (const t of d.tips) line(`  • ${t}`);
    const bs = trip.bookings.filter((b) => b.dayIds.includes(trip.days[v.slot].id));
    for (const b of bs) line(`  🎫 ${b.title}${b.ref ? ` · Ref ${b.ref}` : ''}${b.status === 'todo' ? ' · NOT BOOKED YET' : b.status === 'buy' ? ' · BUY ON THE DAY' : ''}`);
  }

  if (trip.bookings.length) {
    head('Bookings');
    for (const b of trip.bookings) {
      line();
      line(`${b.kind ? `${b.kind}: ` : ''}${b.title}${b.status === 'todo' ? ' (not booked yet)' : b.status === 'buy' ? ' (buy on the day)' : ''}`);
      if (b.dateLine) line(`  ${b.dateLine}`);
      if (b.departs || b.from) line(`  Departs ${[b.departs, b.from].filter(Boolean).join(' from ')}`);
      if (b.arrives || b.to) line(`  Arrives ${[b.arrives, b.to].filter(Boolean).join(' at ')}`);
      if (b.ref) line(`  Ref: ${b.ref}`);
      if (b.seat) line(`  ${seatLabel(b.kind) || ANY_SEAT}: ${b.seat}`);
      if (b.details) line(`  ${b.details}`);
      if (b.notes) line(`  ${b.notes}`);
    }
  }

  const open = trip.toConfirm.filter((q) => !q.done && q.status !== 'ok');
  if (open.length) {
    head('Still to confirm');
    for (const q of open) line(`• ${q.title}${q.notes ? ` – ${q.notes}` : ''}`);
  }

  if (pb.taxiCards.length) {
    head('Taxi cards');
    for (const c of pb.taxiCards) line(`${c.name}: ${c.local}${c.address ? ` · ${c.address}` : ''}`);
  }

  const filled = pb.groups.map((g) => ({ ...g, phrases: g.phrases.filter((p) => p.local) })).filter((g) => g.phrases.length);
  if (filled.length) {
    head(`Phrases${pb.languageName ? ` (${pb.languageName})` : ''}`);
    for (const g of filled) {
      line();
      line(g.name);
      for (const p of g.phrases) line(`  ${p.en} → ${p.local}${p.roman ? ` (${p.roman})` : ''}`);
    }
  }

  const shop = trip.shopping.items.filter((i) => !i.done);
  if (shop.length) {
    head('Shopping list');
    for (const i of shop) line(`• ${i.name}${i.shops.length ? ` – ${i.shops.map((s) => s.name || s.mapQuery).join(', ')}` : ''}`);
  }

  return out.join('\n') + '\n';
}
