"use client";

import { useState } from "react";
import { formatINR } from "@/domain/money";
import type { Leg } from "@/domain/transaction-entry";
import { linkTransfer, suggestTransfers } from "@/domain/transfer-match";
import { useRecordWriter } from "@/features/sync/typed-records";

/**
 * Possible transfers touching this account (#268, ADR-0111): a bank `out` leg and a
 * same-amount `in` leg on another account, within 3 days. Nothing links until the user
 * presses Link, which gives both legs one `transferId` (ADR-0062).
 */
export function TransferSuggestions({
  accountId,
  legs,
  banks,
  nameOf,
}: {
  accountId: string;
  legs: readonly Leg[];
  banks: ReadonlySet<string>;
  nameOf: (id: string) => string;
}) {
  const { save } = useRecordWriter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mine = suggestTransfers(legs, banks).filter(
    (s) =>
      s.out.data.accountId === accountId || s.in.data.accountId === accountId,
  );
  if (mine.length === 0) return null;

  async function link(s: (typeof mine)[number]) {
    setBusy(true);
    setError("");
    try {
      for (const l of linkTransfer(s, crypto.randomUUID()))
        await save("transaction", l.data, l.id);
    } catch {
      setError("Couldn't link. Try again.");
    }
    setBusy(false);
  }

  return (
    <section
      aria-label="Possible transfers"
      className="flex flex-col gap-2 rounded-md border border-neutral-200 p-3 dark:border-neutral-800"
    >
      <h3 className="font-medium">Possible transfers</h3>
      <p className="text-xs text-neutral-500">
        These look like money moved between your own accounts. Link one so it
        doesn't count as money added or withdrawn.
      </p>
      <ul className="flex flex-col gap-2">
        {mine.map((s) => {
          const what = `${formatINR(s.out.data.amount)} from ${nameOf(s.out.data.accountId)} to ${nameOf(s.in.data.accountId)}`;
          return (
            <li
              key={`${s.out.id}:${s.in.id}`}
              className="flex items-center gap-2"
            >
              <span className="flex flex-1 flex-col">
                <span>{what}</span>
                <span className="text-xs text-neutral-500">
                  Out {s.out.data.date} · in {s.in.data.date}
                </span>
              </span>
              <button
                type="button"
                disabled={busy}
                aria-label={`Link ${what} as a transfer`}
                onClick={() => void link(s)}
                className="rounded-md border border-neutral-300 px-3 py-1 font-medium dark:border-neutral-700"
              >
                Link
              </button>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}
