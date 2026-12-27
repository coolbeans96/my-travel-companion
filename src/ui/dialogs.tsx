import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

type Kind = 'primary' | 'ghost' | 'danger';
interface Btn<T> { label: string; value: T; kind?: Kind }
interface Request {
  title: string;
  body?: ComponentChildren;
  buttons: Btn<unknown>[];
  input?: { label: string; value: string };
  resolve: (v: unknown) => void;
}

let current: Request | null = null;
let notify: (() => void) | null = null;
let toastMsg = '';
let toastAction: { label: string; run: () => void } | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** Put this question on screen. One still open gets null, as if dismissed, so whoever asked it never waits forever. */
function show(req: Request | null) {
  const old = current;
  current = req;
  notify?.();
  old?.resolve(null);
}

/** Take away the open question, if any, as if dismissed. */
export const closeDialog = () => show(null);

/** Show a modal with buttons. Resolves the chosen value, or null on Escape. */
export function ask<T>(title: string, body: ComponentChildren, buttons: Btn<T>[]): Promise<T | null> {
  return new Promise((resolve) => {
    show({ title, body, buttons: buttons as Btn<unknown>[], resolve: resolve as (v: unknown) => void });
  });
}

export async function confirmDialog(title: string, body: ComponentChildren, okLabel: string, danger = false): Promise<boolean> {
  const r = await ask(title, body, [
    { label: 'Cancel', value: false, kind: 'ghost' },
    { label: okLabel, value: true, kind: danger ? 'danger' : 'primary' },
  ]);
  return r === true;
}

/** Ask for one line of text. Resolves null on cancel. */
export function promptText(title: string, label: string, value: string, okLabel = 'Save'): Promise<string | null> {
  return new Promise((resolve) => {
    show({
      title,
      input: { label, value },
      buttons: [
        { label: 'Cancel', value: null, kind: 'ghost' },
        { label: okLabel, value: '__input__', kind: 'primary' },
      ],
      resolve: resolve as (v: unknown) => void,
    });
  });
}

/** A short message. With an action (like Undo) it stays longer and shows a button. */
export function toast(msg: string, action?: { label: string; run: () => void }) {
  toastMsg = msg;
  toastAction = action ?? null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastMsg = '';
    toastAction = null;
    notify?.();
  }, action ? 7000 : 2600);
  notify?.();
}

function closeToast() {
  clearTimeout(toastTimer);
  toastMsg = '';
  toastAction = null;
  notify?.();
}

export function DialogHost() {
  const [, force] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const req = current;

  useEffect(() => {
    notify = () => force((n) => n + 1);
    return () => { notify = null; };
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (req && !d.open) {
      setText(req.input?.value ?? '');
      d.showModal();
      if (req.input) setTimeout(() => inputRef.current?.select(), 0);
    }
    if (!req && d.open) d.close();
  }, [req]);

  const finish = (v: unknown) => {
    const r = current;
    current = null;
    force((n) => n + 1);
    if (!r) return;
    if (v === '__input__') r.resolve(text.trim() || null);
    else r.resolve(v);
  };

  return (
    <>
      <dialog ref={ref} aria-labelledby="dlg-title" onCancel={(e) => { e.preventDefault(); finish(null); }}>
        {req && (
          <form
            class="dlg"
            method="dialog"
            onSubmit={(e) => {
              e.preventDefault();
              const primary = req.buttons.find((b) => b.kind !== 'ghost');
              if (req.input) finish('__input__');
              else if (primary) finish(primary.value);
            }}
          >
            <h2 id="dlg-title">{req.title}</h2>
            {req.body && <div>{req.body}</div>}
            {req.input && (
              <div class="field">
                <label for="dlg-input">{req.input.label}</label>
                <input ref={inputRef} id="dlg-input" type="text" value={text} onInput={(e) => setText(e.currentTarget.value)} />
              </div>
            )}
            <div class="btnrow">
              {req.buttons.map((b, i) => (
                <button
                  key={i}
                  type={b.value === '__input__' ? 'submit' : 'button'}
                  class={b.kind ?? 'primary'}
                  onClick={b.value === '__input__' ? undefined : () => finish(b.value)}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </form>
        )}
      </dialog>
      <div aria-live="polite" class="sr-only">{toastMsg}</div>
      {toastMsg && !toastAction && <div class="toast" aria-hidden="true">{toastMsg}</div>}
      {toastMsg && toastAction && (
        <div class="toast withaction">
          <span aria-hidden="true">{toastMsg}</span>
          <button
            type="button"
            onClick={() => {
              const a = toastAction;
              closeToast();
              a?.run();
            }}
          >
            {toastAction.label}
          </button>
          <button type="button" class="x" aria-label="Close this message" onClick={closeToast}>×</button>
        </div>
      )}
    </>
  );
}
