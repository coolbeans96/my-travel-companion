import type { Booking, Phrase, Phrasebook, TaxiCard, Trip } from '../model/schema';
import { todayIndex } from './itinerary';
import { plain } from './places';

/** Languages offered for the phrasebook: BCP 47 code and English name. */
export const LANGUAGES: [string, string][] = [
  ['ar', 'Arabic'], ['zh-CN', 'Chinese (Mandarin, simplified)'], ['zh-TW', 'Chinese (traditional)'], ['yue', 'Cantonese'],
  ['nl', 'Dutch'], ['fr', 'French'], ['de', 'German'], ['el', 'Greek'], ['hi', 'Hindi'], ['id', 'Indonesian'],
  ['it', 'Italian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['ms', 'Malay'], ['pt-PT', 'Portuguese'], ['pt-BR', 'Portuguese (Brazil)'],
  ['ru', 'Russian'], ['es', 'Spanish'], ['th', 'Thai'], ['tr', 'Turkish'], ['vi', 'Vietnamese'],
];

/** Google Translate from English into the trip's language, for filling in a phrase. */
export function translateUrl(text: string, lang: string): string {
  const tl = lang === 'yue' ? 'yue' : lang.split('-')[0] === 'zh' ? lang : lang.split('-')[0];
  return `https://translate.google.com/?sl=en&tl=${encodeURIComponent(tl || 'auto')}&text=${encodeURIComponent(text)}&op=translate`;
}

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Read text aloud in the trip's language with the phone's own voice (works offline where the voice is installed). */
export function speak(text: string, lang: string): boolean {
  if (!canSpeak() || !text.trim()) return false;
  const u = new SpeechSynthesisUtterance(text.replace(/_{2,}/g, '…'));
  u.lang = lang || 'en';
  u.rate = 0.85;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(u.lang.toLowerCase().split('-')[0]));
  if (voice) u.voice = voice;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  return true;
}

/** Phrases most trips need, in English, to fill in with the local words. */
export const STARTER: { name: string; phrases: string[] }[] = [
  { name: 'Basics', phrases: ['Hello', 'Thank you', 'Please', 'Excuse me / sorry', 'Yes / No', 'Do you speak English?', 'I don’t understand'] },
  { name: 'Getting around', phrases: ['Where is ___?', 'How do I get to ___?', 'Please take me to this address', 'How much to ___?', 'Which platform?', 'Stop here, please'] },
  { name: 'Food', phrases: ['A table for ___, please', 'The bill, please', 'I’m allergic to ___', 'No meat, please', 'Water, please', 'Is it spicy?'] },
  { name: 'Shopping', phrases: ['How much is it?', 'Can I pay by card?', 'Do you have a smaller / bigger size?', 'Just looking, thanks', 'Tax-free, please'] },
  { name: 'Emergency', phrases: ['Help!', 'Please call an ambulance', 'Please call the police', 'I need a doctor', 'Where is the hospital?', 'I lost my passport'] },
];

/** Add the starter phrases that aren't in the phrasebook yet. Returns how many were added. */
export function addStarter(pb: Phrasebook): number {
  let n = 0;
  for (const g of STARTER) {
    let group = pb.groups.find((x) => x.name.toLowerCase() === g.name.toLowerCase());
    if (!group) {
      group = { name: g.name, phrases: [] };
      pb.groups.push(group);
    }
    for (const en of g.phrases) {
      if (group.phrases.some((p) => p.en.toLowerCase() === en.toLowerCase())) continue;
      group.phrases.push({ en, local: '', roman: '' });
      n++;
    }
  }
  return n;
}

/**
 * Where the party is staying tonight: the hotel booked for today (or the
 * first night, before the trip), else the day's "Staying at" text. On a day
 * you change hotels both cover it: tonight's is the one the day says you're
 * staying at, else the one that starts later.
 */
export function stayTonight(trip: Trip): { name: string; address: string } | null {
  const ti = todayIndex(trip);
  const order = ti >= 0 ? [ti, ...trip.days.keys()].filter((i) => i >= ti) : [...trip.days.keys()];
  for (const i of order) {
    const day = trip.days[i];
    const hotels = trip.bookings.filter((b) => b.dayIds.includes(day.id) && /hotel|stay|apartment|hostel|ryokan|lodging|accommodation|airbnb/i.test(b.kind));
    const stay = day.stay.trim().toLowerCase();
    const starts = (b: Booking) => trip.days.findIndex((d) => b.dayIds.includes(d.id));
    const hotel = hotels.find((b) => stay && b.title.trim().toLowerCase() === stay)
      ?? hotels.reduce<Booking | undefined>((best, b) => (!best || starts(b) > starts(best) ? b : best), undefined);
    if (hotel) return { name: hotel.title, address: hotel.mapQuery || hotel.details };
    if (day.stay) return { name: day.stay, address: '' };
  }
  return null;
}

export interface FoundPhrase { p: Phrase; gi: number; pi: number }
export interface FoundCard { c: TaxiCard; i: number }

/** Every phrase, with where it is in the phrasebook. */
export const allPhrases = (pb: Phrasebook): FoundPhrase[] =>
  pb.groups.flatMap((g, gi) => g.phrases.map((p, pi) => ({ p, gi, pi })));

/** Phrases and taxi cards with every word searched for: in English, the local words or how to say it. */
export function findPhrases(pb: Phrasebook, query: string): { phrases: FoundPhrase[]; cards: FoundCard[] } {
  // Phones type curly apostrophes, laptops straight ones.
  const flat = (s: string) => plain(s).replace(/['’‘]/g, '');
  const words = flat(query).split(/\s+/).filter(Boolean);
  const has = (...text: string[]) => words.length > 0 && words.every((w) => flat(text.join(' ')).includes(w));
  return {
    phrases: allPhrases(pb).filter(({ p }) => has(p.en, p.local, p.roman)),
    cards: pb.taxiCards.map((c, i) => ({ c, i })).filter(({ c }) => has(c.name, c.local, c.address)),
  };
}

/** The language to mark an address with: only one written in another script, as phones pick Chinese or Japanese shapes by it. */
export const scriptLang = (text: string, lang: string) => (lang && /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(text) ? lang : undefined);
