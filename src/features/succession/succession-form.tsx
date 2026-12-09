"use client";

import { type FormEvent, useId, useState } from "react";
import { istDate } from "@/domain/records/snapshot";
import {
  MAX_CONTACTS,
  MAX_SECTION_CHARS,
  type SuccessionData,
} from "@/domain/records/succession";
import { InvalidRecordError } from "@/domain/records/typed";
import {
  blankContact,
  type ContactDraft,
  draftOf,
  draftProblem,
  packetOf,
  type SuccessionDraft,
} from "@/domain/succession/packet";
import {
  type SecretHintKind,
  secretHints,
} from "@/domain/succession/secret-hints";
import { useRecordWriter } from "@/features/sync/typed-records";

const HINT: Record<SecretHintKind, string> = {
  credential: "This looks like a password or PIN.",
  "card-number": "This looks like a card number.",
  "recovery-words": "This looks like recovery words.",
};

/** One line per kind of secret found; never the matched text (ADR-0097 §5). */
function Hints({ text, id }: { text: string; id: string }) {
  const kinds = [...new Set(secretHints(text).map((h) => h.kind))];
  if (!kinds.length) return null;
  return (
    <ul id={id} className="text-xs text-amber-700 dark:text-amber-400">
      {kinds.map((k) => (
        <li key={k}>{HINT[k]} Say where it's kept instead.</li>
      ))}
    </ul>
  );
}

const field =
  "rounded-md border border-neutral-300 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 dark:border-neutral-700 dark:bg-neutral-900";
const link =
  "self-start underline focus-visible:outline-2 focus-visible:outline-offset-2";

function Section({
  label,
  prompt,
  value,
  onChange,
}: {
  label: string;
  prompt: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  const hasHints = secretHints(value).length > 0;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <p className="text-xs text-neutral-500">{prompt}</p>
      <textarea
        id={id}
        rows={5}
        maxLength={MAX_SECTION_CHARS}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={hasHints ? `${id}-hints` : undefined}
        className={field}
      />
      <Hints text={value} id={`${id}-hints`} />
    </div>
  );
}

function Contact({
  n,
  value,
  onChange,
  onRemove,
}: {
  n: number;
  value: ContactDraft;
  onChange: (c: ContactDraft) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const set = (k: keyof ContactDraft) => (v: string) =>
    onChange({ ...value, [k]: v });
  const input = (k: keyof ContactDraft, label: string, max: number) => (
    <label className="flex flex-col gap-1">
      <span className="text-xs">{label}</span>
      <input
        value={value[k]}
        maxLength={max}
        type={k === "phone" ? "tel" : "text"}
        autoComplete="off"
        onChange={(e) => set(k)(e.target.value)}
        aria-describedby={
          k === "note" && secretHints(value.note).length
            ? `${id}-hints`
            : undefined
        }
        className={field}
      />
    </label>
  );
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
      <legend className="px-1 text-xs text-neutral-500">Contact {n}</legend>
      {input("name", "Name", 80)}
      {input("role", "Who they are (lawyer, CA, banker…)", 80)}
      {input("phone", "Phone", 32)}
      {input("note", "Note", 200)}
      <Hints text={value.note} id={`${id}-hints`} />
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove contact ${n}`}
        className={`${link} text-xs`}
      >
        Remove
      </button>
    </fieldset>
  );
}

/**
 * Your own packet (ADR-0097 §4, §5, §7). The draft lives in this component's state only,
 * never in browser storage, and goes when the page unmounts or the app locks. Hints never
 * block Save; saving sets `reviewedOn` to today and keeps the last print date.
 */
export function SuccessionForm({
  memberId,
  existing,
  saved,
  onSaved,
}: {
  memberId: string;
  existing?: { id: string; data: SuccessionData };
  /** Kept by the page: a save brings a new version, which remounts this form. */
  saved: boolean;
  onSaved: (saved: boolean) => void;
}) {
  const { save } = useRecordWriter();
  const [draft, setDraft] = useState<SuccessionDraft>(() =>
    draftOf(existing?.data),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (p: Partial<SuccessionDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    onSaved(false);
  };
  const setContact = (i: number, c: ContactDraft | null) =>
    patch({
      contacts: c
        ? draft.contacts.map((x, j) => (j === i ? c : x))
        : draft.contacts.filter((_, j) => j !== i),
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = draftProblem(draft);
    if (problem === "empty")
      return setError("Write something in at least one section first.");
    if (problem === "contact-without-name")
      return setError("Each contact needs a name.");
    setBusy(true);
    try {
      const data = packetOf(
        draft,
        memberId,
        istDate(new Date()),
        existing?.data.printedOn,
      );
      await save("succession", data, existing?.id);
      onSaved(true);
    } catch (err) {
      setError(
        err instanceof InvalidRecordError
          ? "Couldn't save: a field is too long."
          : "Couldn't save. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Section
        label="Where things are"
        prompt="The will, documents, locker keys, which banks and brokers, where the recovery kit is kept."
        value={draft.whereThings}
        onChange={(whereThings) => patch({ whereThings })}
      />
      <Section
        label="What to do"
        prompt="The first steps: whom to tell, what to claim, what not to rush."
        value={draft.whatToDo}
        onChange={(whatToDo) => patch({ whatToDo })}
      />
      <div className="flex flex-col gap-2">
        <h3 className="font-medium">Whom to call</h3>
        {draft.contacts.map((c, i) => (
          <Contact
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id until saved.
            key={i}
            n={i + 1}
            value={c}
            onChange={(next) => setContact(i, next)}
            onRemove={() => setContact(i, null)}
          />
        ))}
        {draft.contacts.length < MAX_CONTACTS ? (
          <button
            type="button"
            onClick={() =>
              patch({ contacts: [...draft.contacts, blankContact()] })
            }
            className={link}
          >
            Add a contact
          </button>
        ) : (
          <p className="text-xs text-neutral-500">
            Up to {MAX_CONTACTS} contacts.
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      <output className="text-xs text-neutral-500">
        {saved && "Saved. Everyone in your household will see this version."}
      </output>
      <button
        type="submit"
        disabled={busy}
        className="rounded-md bg-neutral-900 px-3 py-2 font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 dark:bg-white dark:text-neutral-900"
      >
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
