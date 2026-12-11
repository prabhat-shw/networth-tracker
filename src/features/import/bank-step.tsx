"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { type BankStatement, planBank } from "@/domain/import/bank";
import { existingOf } from "@/domain/import/dedupe";
import { formatINR } from "@/domain/money";
import {
  useRecordWriter,
  useTypedRecords,
} from "@/features/sync/typed-records";
import { plural } from "./import-done";
import type { ImportResult } from "./use-import-writer";

const BUTTON =
  "rounded-md bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900";

/**
 * A bank statement goes onto one bank account the user picks (#265, ADR-0110): only legs
 * the account doesn't have are added, and a newer closing balance becomes its value. It
 * never creates an account; with none, it says to add one first.
 */
export function BankStep({
  fileName,
  statement,
  onDone,
  onCancel,
}: {
  fileName: string;
  statement: BankStatement;
  onDone: (result: ImportResult) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const typed = useTypedRecords();
  const { save } = useRecordWriter();
  const accounts = useMemo(
    () =>
      existingOf(typed).filter(
        (e) => e.type === "asset" && e.data.kind === "bankAccount",
      ),
    [typed],
  );
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const account =
    accounts.find((a) => a.id === picked) ??
    (accounts.length === 1 ? accounts[0] : undefined);
  const plan = account
    ? planBank(statement, {
        id: account.id,
        value: account.data.value,
        asOf: account.data.asOf,
        legs: account.legs ?? [],
      })
    : undefined;

  useEffect(() => heading.current?.focus(), []);

  async function confirm() {
    if (!account || !plan) return;
    setBusy(true);
    setError("");
    try {
      for (const leg of plan.add)
        await save("transaction", { ...leg, accountId: account.id });
      if (plan.balance)
        await save(
          "asset",
          { ...account.data, ...plan.balance } as never,
          account.id,
        );
      onDone({
        goals: 0,
        created: 0,
        updated: plan.balance ? 1 : 0,
        transactions: plan.add.length,
      });
    } catch {
      setError(
        "Some transactions weren't saved. Choose the file again: ones already added are skipped.",
      );
      setBusy(false);
    }
  }

  const label = (a: (typeof accounts)[number]) => {
    const d = a.data as { name: string; institution?: string; last4?: string };
    return [d.name, d.institution, d.last4 && `••${d.last4}`]
      .filter(Boolean)
      .join(" · ");
  };

  return (
    <section
      aria-labelledby={`${id}-h`}
      className="flex max-w-xl flex-col gap-3 rounded-md border border-neutral-200 p-4 text-sm dark:border-neutral-800"
    >
      <h2 id={`${id}-h`} ref={heading} tabIndex={-1} className="font-medium">
        Add a bank statement
      </h2>
      <p>
        <strong className="break-all">{fileName}</strong> has{" "}
        {plural(statement.legs.length, "transaction")}. They are added to the
        account you choose; nothing new is created.
      </p>
      {accounts.length === 0 ? (
        <p className="text-amber-800 dark:text-amber-200">
          There's no bank account to add them to. Add the account in Accounts
          first, then import its statement.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-a`} className="font-medium">
            Bank account
          </label>
          <select
            id={`${id}-a`}
            value={account?.id ?? ""}
            onChange={(e) => setPicked(e.target.value)}
            disabled={busy}
            className="rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-900"
          >
            {accounts.length > 1 && <option value="">Choose…</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {label(a)}
              </option>
            ))}
          </select>
        </div>
      )}
      {plan && (
        <ul className="list-disc pl-5" aria-live="polite">
          <li>
            {plural(plan.add.length, "new transaction")}
            {plan.have ? ` (${plan.have} already in the app)` : ""}.
          </li>
          <li>
            {plan.balance
              ? `Balance becomes ${formatINR(plan.balance.value, { decimals: true })} as of ${plan.balance.asOf}.`
              : (plan.balanceNote ?? "The balance is already up to date.")}
          </li>
        </ul>
      )}
      {statement.problems.length > 0 && (
        <details>
          <summary className="text-amber-800 dark:text-amber-200">
            {plural(statement.problems.length, "line")} couldn't be read and
            will be left out
          </summary>
          <ul className="list-disc pl-5">
            {statement.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </details>
      )}
      {error && (
        <p role="alert" className="text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={confirm}
          disabled={busy || !plan || !(plan.add.length || plan.balance)}
          className={BUTTON}
        >
          {busy
            ? "Adding…"
            : plan && !plan.add.length && !plan.balance
              ? "Nothing new to add"
              : plan && !plan.add.length
                ? "Update the balance"
                : `Add ${plural(plan?.add.length ?? 0, "transaction")}`}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-4 py-2 underline disabled:opacity-50"
        >
          Choose another file
        </button>
      </div>
    </section>
  );
}
