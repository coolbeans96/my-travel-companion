import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { go, guardLeaving } from '../router';
import { closeDialog, confirmDialog } from './dialogs';

/**
 * A form with its own address, so the phone's Back button closes it, and Save or
 * Cancel go back to wherever it was opened from. Any other way out asks first
 * when something is typed.
 */
export function useFormPage({ open, home, what, discard }: {
  /** What is being edited; empty while no form is open. */
  open: string;
  /** Where to go when there is nothing to go back to. */
  home: string;
  /** "this booking", for the question. */
  what: string;
  /** Tidy up when the form is left without saving. */
  discard?: () => void;
}) {
  const dirty = useRef(false);
  /** Save, Cancel or Delete was tapped: nothing left to ask. */
  const done = useRef(false);
  /** The form's own address. */
  const at = useRef('');
  const listAt = useRef(0);
  const wasOpen = useRef(false);
  const tidy = useRef(discard);
  tidy.current = discard;

  // Closing the form returns to the same spot in the list.
  useEffect(() => {
    if (!open && wasOpen.current) scrollTo({ top: listAt.current });
    wasOpen.current = !!open;
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    done.current = false;
    at.current = location.hash;
    // Opens at its top. A layout effect, so a form that jumps to one of its boxes does so afterwards.
    scrollTo({ top: 0 });
    const leave = () => {
      // A question the form had asked, such as "Delete this expense?", goes with it.
      closeDialog();
      tidy.current?.();
      return true;
    };
    return guardLeaving(() => {
      if (done.current) return true;
      if (!dirty.current) return leave();
      return confirmDialog('Leave without saving?', <p>Your changes to {what} haven’t been saved.</p>, 'Leave without saving', true).then((ok) => done.current || (ok && leave()));
    });
  }, [open]);

  return {
    /** Open the form at this address. */
    enter: (href: string) => {
      listAt.current = scrollY;
      go(href);
    },
    /** Saved, cancelled or deleted. */
    close: () => {
      if (done.current) return;
      done.current = true;
      // Back was pressed meanwhile: it's already leaving, so there is nothing left to ask or undo.
      if (location.hash !== at.current) closeDialog();
      else if (history.state?.behind) history.back();
      else location.replace(home);
    },
    onDirty: (d: boolean) => { dirty.current = d; },
  };
}
