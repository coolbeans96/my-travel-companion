import type { Leg, Stop } from '../../model/schema';
import { dirUrl, stopTarget } from '../../logic/itinerary';
import {
  KINDS, chooseTransport, clearChoice, fmtKm, fmtMinutes, toggleShortlist, transportOptions,
} from '../../logic/transport';

const ext = { target: '_blank', rel: 'noopener' };

/**
 * The ways to get from one stop to the next. Choose one, or ☆ several to
 * decide later. Changes go straight to `onChange`.
 */
export function LegPicker({ from, to, leg, onChange, onClose }: {
  from: Stop;
  to: Stop;
  leg: Leg;
  onChange: (leg: Leg) => void;
  onClose?: () => void;
}) {
  const opts = transportOptions(from, to);
  const km = opts[0]?.km ?? null;
  const shortlist = leg.shortlist ?? [];
  return (
    <div class="legpick">
      {onClose && <button type="button" class="lp-x" aria-label="Close transport choices" onClick={onClose}>×</button>}
      <p class="lp-head">
        <b>Getting to {to.name}</b>
        {km !== null && <span>{fmtKm(km)} away in a straight line</span>}
      </p>
      <ul>
        {opts.map((o) => {
          const k = KINDS[o.kind];
          const chosen = leg.choice === o.kind;
          const starred = shortlist.includes(o.kind);
          return (
            <li key={o.kind} class={chosen ? 'on' : ''}>
              <span class="lp-ic" aria-hidden="true">{k.icon}</span>
              <span class="lp-name">
                {k.label}
                {o.minutes !== null && <small>about {fmtMinutes(o.minutes)}</small>}
              </span>
              <button
                type="button"
                class={`lp-star${starred ? ' on' : ''}`}
                aria-pressed={starred}
                aria-label={`Shortlist ${k.label}`}
                title="Shortlist, to decide later"
                onClick={() => onChange(toggleShortlist(leg, o.kind))}
              >
                {starred ? '★' : '☆'}
              </button>
              <span class="lp-acts">
              <a class="btn" href={dirUrl(stopTarget(from), stopTarget(to), k.travelMode)} {...ext} aria-label={`Check ${k.label} in Google Maps`}>Check</a>
              <button
                type="button"
                class={chosen ? 'primary' : 'ghost'}
                aria-pressed={chosen}
                onClick={() => {
                  onChange(chosen ? clearChoice(leg) : chooseTransport(leg, o));
                  if (!chosen) onClose?.(); // chosen: nothing left to do here
                }}
              >
                {chosen ? 'Chosen' : 'Choose'}
              </button>
              </span>
            </li>
          );
        })}
      </ul>
      <p class="hint">
        {km === null
          ? 'Add map positions for both stops to see rough times. '
          : 'Times are rough, worked out from the distance. '}
        <b>Check</b> opens Google Maps with real times, including trains and buses. ☆ several to decide later.
      </p>
    </div>
  );
}

/** One line for a journey nobody has chosen yet: the shortlist, or a few quick options. */
export function LegSummary({ from, to, leg }: { from: Stop; to: Stop; leg: Leg | undefined }) {
  const opts = transportOptions(from, to);
  const shortlist = leg?.shortlist ?? [];
  const shown = shortlist.length ? opts.filter((o) => shortlist.includes(o.kind)) : opts.slice(0, 3);
  return (
    <>
      <span class="lp-label">{shortlist.length ? 'Options:' : 'How to get there?'}</span>
      {shown.map((o) => (
        <span key={o.kind} class="lp-chip">
          {KINDS[o.kind].icon} {o.minutes !== null ? `~${fmtMinutes(o.minutes)}` : KINDS[o.kind].label}
        </span>
      ))}
    </>
  );
}
