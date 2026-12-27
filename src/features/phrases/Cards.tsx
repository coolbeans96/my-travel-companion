import type { Phrase, TaxiCard, Trip } from '../../model/schema';
import { ShowCard } from '../../ui/ShowCard';
import { canSpeak, scriptLang, speak, stayTonight } from '../../logic/phrases';

/* The full-screen cards to hold up to someone. */

const say = (text: string, lang: string) =>
  canSpeak() && text && <button type="button" class="ghost" onClick={() => speak(text, lang)}>🔊 Say it</button>;

export function PhraseShow({ p, lang, onClose }: { p: Phrase; lang: string; onClose: () => void }) {
  return (
    <ShowCard label={p.en || p.local} onClose={onClose} actions={say(p.local, lang)}>
      <p class="sc-big" lang={lang || undefined} dir="auto">{p.local}</p>
      {p.roman && <p class="sc-mid">{p.roman}</p>}
      {p.en && <p class="sc-small">{p.en}</p>}
    </ShowCard>
  );
}

export function TaxiShow({ trip, c, onClose }: { trip: Trip; c: TaxiCard; onClose: () => void }) {
  const pb = trip.phrasebook;
  // Use the phrasebook's own "take me to" line when it's filled in.
  const ask = pb.groups.flatMap((g) => g.phrases).find((p) => /take me to/i.test(p.en) && p.local);
  return (
    <ShowCard label={`Taxi card: ${c.name || c.local}`} onClose={onClose} actions={say([ask?.local, c.local].filter(Boolean).join('. '), pb.language)}>
      <p class="sc-small">{ask ? <span lang={pb.language || undefined} dir="auto">{ask.local}</span> : 'Please take me to:'}</p>
      <p class="sc-big" lang={(c.local && pb.language) || undefined} dir="auto">{c.local || c.name}</p>
      {c.address && <p class="sc-mid" lang={scriptLang(c.address, pb.language)} dir="auto">{c.address}</p>}
      {c.local && c.name && c.name !== c.local && <p class="sc-small">{c.name}</p>}
    </ShowCard>
  );
}

export function SosShow({ trip, onClose, onEdit }: { trip: Trip; onClose: () => void; onEdit: () => void }) {
  const pb = trip.phrasebook;
  const stay = stayTonight(trip);
  const help = pb.groups.flatMap((g) => g.phrases).filter((p) => p.local && /help|ambulance|doctor|police|hospital/i.test(p.en)).slice(0, 3);
  return (
    <ShowCard label="Emergency card" onClose={onClose} actions={<button type="button" class="ghost" onClick={onEdit}>Edit card</button>}>
      <div class="sos">
        {pb.emergency.length ? (
          <ul class="sos-nums">
            {pb.emergency.map((x, i) => (
              <li key={i}><a href={`tel:${x.number.replace(/[^\d+]/g, '')}`}><b>{x.number}</b><span>{x.label}</span></a></li>
            ))}
          </ul>
        ) : (
          <p class="sc-mid">No emergency numbers yet. Tap Edit card to add them.</p>
        )}
        {help.length > 0 && (
          <ul class="sos-help">
            {help.map((p) => {
              const words = <><b lang={pb.language || undefined} dir="auto">{p.local}</b> <small>{p.en}</small></>;
              return (
                <li key={p.en}>
                  {canSpeak() ? (
                    <button type="button" class="sos-say" aria-label={`Say “${p.en}”`} onClick={() => speak(p.local, pb.language)}><span aria-hidden="true">🔊</span> {words}</button>
                  ) : words}
                </li>
              );
            })}
          </ul>
        )}
        {stay && (
          <div class="sos-stay">
            <small>We are staying at</small>
            <b>{stay.name.replace(/\s*\(fictional\)/i, '')}</b>
            {stay.address && <span lang={scriptLang(stay.address, pb.language)}>{stay.address}</span>}
          </div>
        )}
        {trip.travellers.length > 0 && <p class="sc-small">Travellers: {trip.travellers.map((t) => t.name).join(', ')}</p>}
        {pb.emergencyNotes && <p class="sos-notes">{pb.emergencyNotes}</p>}
      </div>
    </ShowCard>
  );
}
