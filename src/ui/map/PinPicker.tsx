import { useEffect, useRef, useState } from 'preact/hooks';

/** The button on a map that opens a list of which kinds of pin to show. `kinds`: id, name and colour. */
export function PinPicker<K extends string>({ kinds: all, counts, hidden, onChange }: {
  kinds: readonly (readonly [K, string, string])[];
  counts: Record<K, number>;
  hidden: K[];
  onChange: (hidden: K[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // A tap anywhere else closes the list.
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);
  const kinds = all.filter(([k]) => counts[k] > 0);
  const off = kinds.filter(([k]) => hidden.includes(k)).length;
  return (
    <div class="pinpick" ref={box}>
      <button type="button" class="roundbtn" aria-expanded={open} aria-label={off ? `Filter: ${off} hidden` : 'Filter'} title="Filter" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 4H15M3.5 8H12.5M6 12H10" /></svg>
        {off > 0 && <span class="off" aria-hidden="true">{off}</span>}
      </button>
      {open && (
        <div class="pinopts" role="group" aria-labelledby="pinopts-h">
          <p id="pinopts-h">Show on map</p>
          {kinds.map(([k, label, color]) => (
            <label key={k}>
              <input type="checkbox" checked={!hidden.includes(k)} onChange={(e) => onChange(e.currentTarget.checked ? hidden.filter((x) => x !== k) : [...hidden, k])} />
              <i style={{ background: color }} aria-hidden="true" />{label} <small>{counts[k]}</small>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
