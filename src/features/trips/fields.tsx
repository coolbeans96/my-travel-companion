import { useState } from 'preact/hooks';
import { MAX_TRAVELLERS } from '../../model/schema';

export const COMMON_CURRENCIES = [
  'BND', 'SGD', 'MYR', 'JPY', 'KRW', 'THB', 'IDR', 'PHP', 'VND', 'CNY', 'HKD', 'TWD',
  'USD', 'EUR', 'GBP', 'AUD', 'NZD', 'CAD', 'CHF', 'INR', 'AED', 'SAR', 'TRY',
];

export function CurrencyList() {
  return (
    <datalist id="currency-list">
      {COMMON_CURRENCIES.map((c) => <option key={c} value={c} />)}
    </datalist>
  );
}

export const isCurrency = (s: string) => /^[A-Za-z]{3}$/.test(s.trim());

const splitCurs = (v: string) => v.split(/[\s,]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);

/**
 * The trip's local currencies as removable chips plus an Add box.
 * `value` stays a comma-separated string so the settings form can check it.
 */
export function CurrencyChips({ base, value, onChange }: { base: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const list = [...new Set(splitCurs(value))].filter((c) => c !== base.toUpperCase());
  const add = () => {
    const c = text.trim().toUpperCase();
    if (!c) return;
    if (!isCurrency(c)) return setErr('Use a 3-letter code, like JPY.');
    if (c === base.toUpperCase()) return setErr(`${c} is already your home currency.`);
    setErr('');
    setText('');
    if (!list.includes(c)) onChange([...list, c].join(', '));
  };
  return (
    <div class="field">
      <label for="ts-others">Trip currencies</label>
      {list.length > 0 && (
        <ul class="curchips" aria-label="Trip currencies">
          {list.map((c) => (
            <li key={c}>
              {c}
              <button type="button" aria-label={`Remove ${c}`} onClick={() => onChange(list.filter((x) => x !== c).join(', '))}>×</button>
            </li>
          ))}
        </ul>
      )}
      <div class="addrow">
        <input
          id="ts-others"
          type="text"
          list="currency-list"
          maxLength={3}
          autoCapitalize="characters"
          value={text}
          placeholder={list.length ? 'Add another, e.g. SGD' : 'e.g. JPY'}
          onInput={(e) => setText(e.currentTarget.value.toUpperCase())}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
        />
        <button type="button" class="ghost" onClick={add}>Add</button>
      </div>
      <p class="err" role="alert">{err}</p>
      <p class="hint">The local money you’ll spend. Add as many as you need; each one saves straight away.</p>
    </div>
  );
}

export interface TravellerDraft {
  id?: string;
  name: string;
  short: string;
  locked?: string;
}

/** Edit 1–6 travellers: name and a short label. */
export function TravellersEditor(props: {
  value: TravellerDraft[];
  onChange: (v: TravellerDraft[]) => void;
  onRemove?: (i: number) => boolean;
}) {
  const { value, onChange } = props;
  const set = (i: number, patch: Partial<TravellerDraft>) => onChange(value.map((t, k) => (k === i ? { ...t, ...patch } : t)));
  return (
    <fieldset class="field" style="border:0;padding:0;margin:0 0 14px">
      <legend class="lbl">Travellers ({value.length} of {MAX_TRAVELLERS})</legend>
      <ul class="travellers">
        {value.map((t, i) => (
          <li key={t.id ?? i}>
            <div>
              <label for={`tv-name-${i}`}>Name</label>
              <input
                id={`tv-name-${i}`}
                type="text"
                value={t.name}
                maxLength={40}
                autocomplete="off"
                onInput={(e) => {
                  const name = e.currentTarget.value;
                  const autoShort = !t.short || t.short === t.name.slice(0, 3);
                  set(i, autoShort ? { name, short: name.trim().slice(0, 3) } : { name });
                }}
              />
            </div>
            <div>
              <label for={`tv-short-${i}`}>Short</label>
              <input id={`tv-short-${i}`} type="text" value={t.short} maxLength={3} onInput={(e) => set(i, { short: e.currentTarget.value })} />
            </div>
            <button
              type="button"
              class="x"
              aria-label={`Remove ${t.name || 'traveller ' + (i + 1)}`}
              disabled={value.length <= 1}
              onClick={() => {
                if (props.onRemove && !props.onRemove(i)) return;
                onChange(value.filter((_, k) => k !== i));
              }}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      {value.length < MAX_TRAVELLERS && (
        <button type="button" class="ghost" onClick={() => onChange([...value, { name: '', short: '' }])}>
          Add traveller
        </button>
      )}
      <p class="hint">The short label (1–3 letters) is used on small buttons, like “F” or “Ana”.</p>
    </fieldset>
  );
}
