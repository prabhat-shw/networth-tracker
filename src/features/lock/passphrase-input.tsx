"use client";

// A password-type field with a show/hide button (#375). Every passphrase field and the CAS
// PDF password use it. Hidden by default, and hidden again after its form submits; state
// is per mount, so a lock (which unmounts the field) also hides it. The button's name is
// text content, not aria-label, so `getByLabel("Passphrase")` still finds only the field.
import {
  type ComponentProps,
  type Ref,
  useEffect,
  useRef,
  useState,
} from "react";

type Props = Omit<ComponentProps<"input">, "type" | "ref"> & {
  ref?: Ref<HTMLInputElement>;
  /** What the button names: "passphrase" or "password". */
  noun?: string;
};

export function PassphraseInput({
  ref,
  noun = "passphrase",
  className = "",
  ...input
}: Props) {
  const [shown, setShown] = useState(false);
  const field = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const form = field.current?.form;
    if (!form) return;
    const hide = () => setShown(false);
    form.addEventListener("submit", hide);
    return () => form.removeEventListener("submit", hide);
  }, []);

  const setRef = (el: HTMLInputElement | null) => {
    field.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };

  function toggle() {
    const el = field.current;
    const start = el?.selectionStart ?? null;
    const end = el?.selectionEnd ?? null;
    setShown((s) => !s);
    // Changing `type` can reset the cursor; put focus and selection back after render.
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      if (start !== null && end !== null) el.setSelectionRange(start, end);
    });
  }

  return (
    <div className="relative flex">
      <input
        {...input}
        ref={setRef}
        type={shown ? "text" : "password"}
        className={`w-full pr-11 ${className}`}
      />
      <button
        type="button"
        aria-pressed={shown}
        disabled={input.disabled}
        // Keep focus in the field on a mouse or touch press.
        onPointerDown={(e) => e.preventDefault()}
        onClick={toggle}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-neutral-500 hover:text-neutral-800 disabled:opacity-60 dark:hover:text-neutral-200"
      >
        <span className="sr-only">
          {shown ? `Hide ${noun}` : `Show ${noun}`}
        </span>
        <Eye open={!shown} />
      </button>
    </div>
  );
}

function Eye({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M3 3l18 18" />}
    </svg>
  );
}
