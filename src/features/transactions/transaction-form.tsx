"use client";

import { type FormEvent, useState } from "react";
import {
  draftOf,
  type EntryKind,
  type Leg,
  legsToDelete,
  planEntry,
} from "@/domain/transaction-entry";
import { paiseToInput } from "@/features/add/fields";
import { parseRupees, today } from "@/features/add/kinds";
import { useRecordWriter } from "@/features/sync/typed-records";

const field =
  "rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700";
const button =
  "rounded-md border border-neutral-300 px-3 py-2 font-medium disabled:opacity-50 dark:border-neutral-700";

export const KIND_LABEL: Readonly<Record<EntryKind, string>> = {
  in: "Money in",
  out: "Money out",
  transferOut: "Transfer to another account",
  transferIn: "Transfer from another account",
};

const PROBLEM = {
  noOtherAccount: "Pick the other account.",
  sameAccount: "A transfer needs two different accounts.",
};

/**
 * Add or edit one entry on an account (#198, ADR-0076). A transfer saves both legs; Delete
 * removes both. `legs` is every leg in the household, to find a transfer's other side.
 */
export function TransactionForm({
  accountId,
  accounts,
  legs,
  editing,
  onDone,
}: {
  accountId: string;
  accounts: readonly { id: string; name: string }[];
  legs: readonly Leg[];
  editing?: { leg: Leg; other?: Leg };
  onDone: () => void;
}) {
  const { save, remove } = useRecordWriter();
  const start = editing ? draftOf(editing.leg, editing.other) : undefined;
  const [kind, setKind] = useState<EntryKind>(start?.kind ?? "in");
  const [amount, setAmount] = useState(start ? paiseToInput(start.amount) : "");
  const [date, setDate] = useState(start?.date ?? today());
  const [other, setOther] = useState(start?.otherAccountId ?? "");
  const [description, setDescription] = useState(start?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  const paise = parseRupees(amount);
  const transfer = kind === "transferIn" || kind === "transferOut";
  const plan =
    paise !== null && paise > 0 && date
      ? planEntry(
          {
            kind,
            accountId,
            otherAccountId: other || undefined,
            amount: paise,
            date,
            description: description.trim() || undefined,
          },
          editing ?? {},
          () => crypto.randomUUID(),
        )
      : undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!plan?.ok) return;
    setBusy(true);
    setError("");
    try {
      for (const l of plan.save) await save("transaction", l.data, l.id);
      for (const id of plan.remove) await remove(id);
      onDone();
    } catch {
      setError("Couldn't save. Try again.");
      setBusy(false);
    }
  }

  async function del() {
    if (!editing) return;
    setBusy(true);
    try {
      for (const id of legsToDelete(legs, editing.leg)) await remove(id);
      onDone();
    } catch {
      setError("Couldn't delete. Try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 text-sm">
      <label className="flex flex-col gap-1">
        Type
        <select
          aria-label="Type"
          value={kind}
          onChange={(e) => setKind(e.target.value as EntryKind)}
          className={field}
        >
          {Object.entries(KIND_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {transfer && (
        <label className="flex flex-col gap-1">
          {kind === "transferOut" ? "To account" : "From account"}
          <select
            aria-label={kind === "transferOut" ? "To account" : "From account"}
            value={other}
            onChange={(e) => setOther(e.target.value)}
            className={field}
          >
            <option value="">Choose…</option>
            {accounts
              .filter((a) => a.id !== accountId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1">
        Amount ₹
        <input
          inputMode="decimal"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={amount !== "" && (paise === null || paise <= 0)}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1">
        Date
        <input
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1">
        Description (optional)
        <input
          maxLength={120}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={field}
        />
      </label>
      {plan && !plan.ok && other !== "" && (
        <p className="text-amber-700 dark:text-amber-300">
          {PROBLEM[plan.problem]}
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!plan?.ok || busy} className={button}>
          Save
        </button>
        <button type="button" onClick={onDone} className={button}>
          Cancel
        </button>
        {editing &&
          (confirming ? (
            <button
              type="button"
              onClick={del}
              disabled={busy}
              className={`${button} text-red-600`}
            >
              {editing.other ? "Yes, delete both sides" : "Yes, delete"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className={`${button} text-red-600`}
            >
              Delete
            </button>
          ))}
      </div>
    </form>
  );
}
