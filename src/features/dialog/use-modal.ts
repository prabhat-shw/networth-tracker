"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Where focus lands when the opener itself is gone: the page's heading (ADR-0091). */
export function focusPageHeading() {
  const h =
    document.querySelector<HTMLElement>("main h1") ??
    document.querySelector<HTMLElement>("h1");
  if (!h) return;
  if (!h.hasAttribute("tabindex")) h.tabIndex = -1;
  h.focus({ preventScroll: true });
}

/**
 * One native modal `<dialog>` and the button that opens it (UX.md §9, #233, ADR-0091).
 * `showModal()` gives the focus trap, Escape and the scrim. Focus goes back to the opener on
 * every close, not only when the browser remembers it: a deep-linked dialog (`startOpen`) had
 * no opener focused. When the opener unmounts while it or its dialog holds focus (a deleted
 * row, the first-account button swapped for "Add", a row tagged out of a list), focus goes to
 * the page heading instead of the document body. `onClosed` runs on every close.
 */
export function useModal({
  startOpen = false,
  onClosed,
}: {
  startOpen?: boolean;
  onClosed?: () => void;
} = {}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(startOpen);

  useEffect(() => {
    const d = dialog.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);

  // A layout cleanup runs before React detaches the DOM, so focus is still where it was.
  // While the dialog is open nothing behind it can hold focus, so body counts as ours too
  // (a form disables its focused Save button while it writes).
  useLayoutEffect(() => {
    const o = opener.current;
    const d = dialog.current;
    return () => {
      const a = document.activeElement;
      const lost = !a || a === document.body;
      if (!(a === o || (a && d?.contains(a)) || (d?.open && lost))) return;
      setTimeout(() => {
        const now = document.activeElement;
        if (!now || now === document.body || !now.isConnected)
          focusPageHeading();
      });
    };
  }, []);

  /** The dialog's `close` event: state follows the browser, focus returns to the opener. */
  const handleClose = () => {
    setOpen(false);
    onClosed?.();
    opener.current?.focus();
  };

  return {
    dialog,
    opener,
    open,
    show: () => setOpen(true),
    hide: () => setOpen(false),
    handleClose,
  };
}
