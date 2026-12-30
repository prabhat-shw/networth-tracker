"use client";

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { PassphraseInput } from "@/features/lock/passphrase-input";

/**
 * Asks for a protected PDF's password (ADR-0098 §3, ADR-0107). The password lives only in
 * this field's state until it is sent to the parse worker, and the field is emptied as it
 * goes: it is never stored, logged or put in a URL. A wrong one is asked again in place.
 */
export function PasswordStep({
  fileName,
  wrong,
  busy,
  onSubmit,
  onCancel,
}: {
  fileName: string;
  /** The last password didn't open the file. */
  wrong: boolean;
  busy: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [password, setPassword] = useState("");
  const field = useRef<HTMLInputElement>(null);

  // Focus on arrival and after a wrong password, so it can be typed again at once.
  useEffect(() => {
    if (!busy) field.current?.focus();
  }, [busy]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    const sent = password;
    setPassword("");
    onSubmit(sent);
  }

  return (
    <form
      onSubmit={submit}
      className="flex max-w-md flex-col gap-2 rounded-md border border-neutral-200 p-4 text-sm dark:border-neutral-800"
      aria-describedby={`${id}-about`}
    >
      <p id={`${id}-about`}>
        <strong className="break-all">{fileName}</strong> is protected. A CAS
        uses the password you chose when you asked for it (often your PAN in
        capitals). It opens the file on this device and isn't saved.
      </p>
      <label htmlFor={id} className="font-medium">
        PDF password
      </label>
      <PassphraseInput
        noun="password"
        ref={field}
        id={id}
        autoComplete="off"
        spellCheck={false}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={busy}
        aria-invalid={wrong || undefined}
        aria-errormessage={wrong ? `${id}-wrong` : undefined}
        className="rounded-md border border-neutral-300 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900"
      />
      {wrong && (
        <p
          id={`${id}-wrong`}
          role="alert"
          className="text-red-700 dark:text-red-300"
        >
          That password doesn't open this PDF. Try again.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!password || busy}
          className="rounded-md bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
        >
          {busy ? "Opening…" : "Open"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded-md px-4 py-2 underline disabled:opacity-50"
        >
          Choose another file
        </button>
      </div>
    </form>
  );
}
