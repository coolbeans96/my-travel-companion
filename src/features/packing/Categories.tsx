import { useRef, useState } from 'preact/hooks';
import type { Trip } from '../../model/schema';
import { toast } from '../../ui/dialogs';
import {
  addCategory, categoriesOf, categoryEmoji, categoryLabel, categorySuggestions, forgetCategory, nameCategory, putCategoryBack,
  rememberCategory, removeCategory, renameCategory, typeEmoji,
} from '../../logic/packing';
import type { SaveTrip } from './PackTable';

/** Add your own categories, change their name and emoji, remove them, and pick from suggestions. */
export function Categories({ trip, save, onRenamed }: { trip: Trip; save: SaveTrip; onRenamed: (from: string, to: string) => void }) {
  const [text, setText] = useState('');
  const [, bump] = useState(0);
  const { suggested, mine } = categorySuggestions(trip);
  const add = async (name: string, remember = true) => {
    if (!name.trim()) return;
    let used = '';
    let had = false;
    await save((t) => {
      const n = t.packing.categories.length;
      used = addCategory(t, name);
      had = t.packing.categories.length === n;
    });
    if (had) return toast('There’s already a category with that name');
    if (remember) rememberCategory(used);
    toast(`Added “${categoryLabel(used)}”`);
  };
  return (
    <details class="pk-cat pk-manage">
      <summary>🗂️ Categories</summary>
      <p class="hint">Add your own categories. They’re remembered on this phone and offered on your other trips too.</p>
      <form class="pk-add" onSubmit={(e) => { e.preventDefault(); void add(text); setText(''); }}>
        <input type="text" value={text} maxLength={40} placeholder="New category" aria-label="New category" onInput={(e) => setText(e.currentTarget.value)} />
        <button class="primary" type="submit">Add</button>
      </form>
      {(suggested.length > 0 || mine.length > 0) && (
        <div class="pk-sugg">
          {mine.length > 0 && <span>Yours:</span>}
          {mine.map((c) => (
            <span key={c} class="pk-mine">
              <button type="button" class="btn" onClick={() => add(c)}>+ {c}</button>
              <button type="button" class="link" aria-label={`Stop offering ${c}`} onClick={() => { forgetCategory(c); bump((n) => n + 1); }}>×</button>
            </span>
          ))}
          {suggested.length > 0 && <span>Suggested:</span>}
          {suggested.map((c) => <button key={c} type="button" class="btn" onClick={() => add(c, false)}>+ {c}</button>)}
        </div>
      )}
      {categoriesOf(trip).map((c) => <CategoryRow key={c} trip={trip} c={c} save={save} onRenamed={onRenamed} />)}
    </details>
  );
}

/** The emoji and name are edited in place, and saved on leaving the row. */
function CategoryRow({ trip, c, save, onRenamed }: { trip: Trip; c: string; save: SaveTrip; onRenamed: (from: string, to: string) => void }) {
  const label = categoryLabel(c);
  // Null until changed here.
  const [emoji, setEmoji] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const busy = useRef(false);
  const reset = () => { setEmoji(null); setName(null); };
  const commit = async () => {
    if (busy.current || (emoji === null && name === null)) return;
    // An emoji the name was given anyway follows the new name; one chosen by hand stays.
    const to = nameCategory(emoji ?? (label === c ? '' : categoryEmoji(c)), name ?? label);
    if (!to) {
      reset();
      return toast(to === null ? 'Use one emoji, or leave it empty' : 'A category needs a name');
    }
    if (to === c) return reset();
    busy.current = true;
    let ok = false;
    await save((t) => { ok = renameCategory(t, c, to); }).finally(() => { busy.current = false; reset(); });
    if (!ok) return toast('There’s already a category with that name');
    rememberCategory(categoryLabel(to));
    onRenamed(c, to);
    toast('Saved');
  };
  const remove = async () => {
    if (busy.current) return; // a double tap
    const items = trip.packing.items.filter((k) => k.category === c).length;
    if (items && label.toLowerCase() === 'other') return toast('Move its items to another category first');
    busy.current = true;
    let gone: ReturnType<typeof removeCategory> | undefined;
    await save((t) => { gone = removeCategory(t, c); }).finally(() => { busy.current = false; });
    toast(items ? `Removed. Its ${items === 1 ? 'item is' : `${items} items are`} now in Other` : `Removed “${label}”`, {
      label: 'Undo',
      run: () => void save((t) => { if (gone) putCategoryBack(t, gone); }),
    });
  };
  return (
    <div class="pk-catrow" role="group" aria-label={label}
      onFocusOut={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void commit(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); e.target.blur(); } }}>
      <input type="text" class="pk-emoji" value={emoji ?? categoryEmoji(c)} aria-label={`Emoji for ${label}`}
        onFocus={(e) => e.currentTarget.select()} onInput={(e) => setEmoji(typeEmoji(e.currentTarget.value, emoji ?? categoryEmoji(c)))} />
      <input type="text" value={name ?? label} maxLength={40} aria-label={`Name of ${label}`} onInput={(e) => setName(e.currentTarget.value)} />
      <button type="button" class="btn iconish" aria-label={`Remove ${label}`} onClick={remove}>×</button>
    </div>
  );
}
