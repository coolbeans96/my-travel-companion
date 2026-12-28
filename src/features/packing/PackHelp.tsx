import { useState } from 'preact/hooks';
import type { Traveller } from '../../model/schema';

/** The "?" at the top right, and the short guide it opens: only what this list shows. */
export function usePackHelp({ people, person, short }: { people: Traveller[]; person?: Traveller; short: string[] }) {
  const [open, setOpen] = useState(false);
  const all = !person && people.length > 1;
  const [a, b] = people;
  const button = (
    <button type="button" class="help-b" aria-expanded={open} aria-controls="pk-help" aria-label="How packing works" onClick={() => setOpen(!open)}>
      <span aria-hidden="true">?</span>
    </button>
  );
  const guide = (
    <dl class="help" id="pk-help" hidden={!open}>
      {all && <div><dt><span class="pk-av" aria-hidden="true">{short[1]}</span></dt><dd><b>Filled circle:</b> {b.name} needs it</dd></div>}
      <div><dt><span class="tick" aria-hidden="true">✓</span></dt><dd><b>Tick:</b> it’s packed</dd></div>
      {all && people.length === 2 && (
        <>
          <div><dt><span class="dash" aria-hidden="true">+</span></dt><dd><b>Plus:</b> tap to pack it for someone else</dd></div>
          <div><dt><span class="dash" aria-hidden="true">{short[0]}</span></dt><dd><b>Letter:</b> {a.name} packs it instead. Tap to undo</dd></div>
        </>
      )}
      {all && people.length > 2 && <div><dt aria-hidden="true">{short[0]}</dt><dd><b>Letter:</b> {a.name} packs it instead</dd></div>}
      <div><dt aria-hidden="true">Aa</dt><dd><b>Name:</b> tap to edit{people.length > 1 ? ' or choose who packs it' : ''}, hold and slide to move</dd></div>
    </dl>
  );
  return { button, guide };
}
