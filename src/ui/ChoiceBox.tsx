import type { InputHTMLAttributes } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { matchPlaces } from '../logic/places';

/**
 * A text box with suggestions: type anything, with matching choices listed
 * below, or tap ▾ for all of them. The list is part of the page: Android shows
 * a browser's own suggestions only above the keyboard, and only the matches.
 * The form has its own <label>; `label` here names the arrow and the list.
 */
export function ChoiceBox({ id, label, value, options, onChange, ...input }: {
  id: string;
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
} & Pick<InputHTMLAttributes<HTMLInputElement>, 'class' | 'placeholder' | 'maxLength' | 'autoCapitalize' | 'onKeyDown'>) {
  const [open, setOpen] = useState(false);
  /** Typing since the last pick: only then are matches suggested. */
  const [typing, setTyping] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) field.current?.scrollIntoView({ block: 'center' });
  }, [open]);

  const shown = open
    ? options
    : typing && !options.includes(value)
      ? matchPlaces(options.map((name) => ({ name })), value).map((o) => o.name)
      : [];
  const pick = (v: string) => {
    box.current?.blur();
    setOpen(false);
    setTyping(false);
    onChange(v);
  };
  return (
    <div class="cb" ref={field}>
      <div class="pb">
        <input
          {...input}
          id={id}
          ref={box}
          type="text"
          autoComplete="off"
          value={value}
          onInput={(e) => {
            setOpen(false);
            setTyping(true);
            onChange(e.currentTarget.value);
          }}
        />
        {options.length > 0 && (
          <button
            type="button"
            class="pb-open"
            aria-expanded={open}
            aria-label={`${label}: show the list`}
            onClick={() => {
              box.current?.blur();
              setTyping(false);
              setOpen(!open);
            }}
          >
            {open ? '▴' : '▾'}
          </button>
        )}
      </div>
      {shown.length > 0 && (
        <div class="pb-list">
          <ul aria-label={`${label}: choices`}>
            {shown.map((o) => <li key={o}><button type="button" onClick={() => pick(o)}>{o}</button></li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
