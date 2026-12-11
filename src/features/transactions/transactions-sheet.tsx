"use client";

import { useEffect, useId, useRef, useState } from "react";
import { formatINR } from "@/domain/money";
import { isPriced, type PricedAsset } from "@/domain/sell";
import {
  accountHistory,
  counterpart,
  type Leg,
} from "@/domain/transaction-entry";
import { useModal } from "@/features/dialog/use-modal";
import { useTypedRecords } from "@/features/sync/typed-records";
import { SellForm } from "./sell-form";
import { TransactionForm } from "./transaction-form";
import { TransferSuggestions } from "./transfer-suggestions";

/** Every readable leg, every readable account by name, bank accounts, and sellable holdings. */
function useLedger() {
  const typed = useTypedRecords();
  const legs: Leg[] = typed.transaction.flatMap((e) =>
    e.result.status === "ok" ? [{ id: e.id, data: e.result.value }] : [],
  );
  const accounts = [...typed.asset, ...typed.liability].flatMap((e) =>
    e.result.status === "ok" ? [{ id: e.id, name: e.result.value.name }] : [],
  );
  const priced = new Map<string, PricedAsset>();
  const banks = new Set<string>();
  for (const e of typed.asset) {
    if (e.result.status !== "ok") continue;
    if (isPriced(e.result.value)) priced.set(e.id, e.result.value);
    if (e.result.value.kind === "bankAccount") banks.add(e.id);
  }
  return { legs, accounts, priced, banks };
}

/**
 * An account's transactions (#198, ADR-0076): a sheet opened from its Accounts row, newest
 * first, with add, edit and delete. Recording a transaction doesn't change the account's
 * value (ADR-0062); it gives returns real cash-flow dates.
 */
export function TransactionsSheet({
  accountId,
  name,
}: {
  accountId: string;
  name: string;
}) {
  const { dialog, opener, open, show, hide, handleClose } = useModal();
  const titleId = useId();
  const { legs } = useLedger();
  const count = legs.filter((l) => l.data.accountId === accountId).length;
  const close = hide;
  return (
    <>
      <button
        ref={opener}
        type="button"
        aria-label={`Transactions for ${name}`}
        onClick={show}
        className="text-xs text-neutral-500 underline"
      >
        {count === 0
          ? "Add transaction"
          : `${count} transaction${count === 1 ? "" : "s"}`}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={handleClose}
        className="m-0 mt-auto max-h-[90dvh] w-full max-w-none rounded-t-xl bg-white p-4 text-neutral-900 backdrop:bg-black/40 sm:m-auto sm:max-w-lg sm:rounded-xl dark:bg-neutral-900 dark:text-neutral-100"
      >
        {open && (
          <div className="flex flex-col gap-4">
            <header className="flex items-center gap-2">
              <h2 id={titleId} className="flex-1 text-lg font-semibold">
                {name}: transactions
              </h2>
              <button type="button" onClick={close} aria-label="Close">
                ✕
              </button>
            </header>
            <History accountId={accountId} />
          </div>
        )}
      </dialog>
    </>
  );
}

function History({ accountId }: { accountId: string }) {
  const { legs, accounts, priced, banks } = useLedger();
  // `null`: the list; `"new"`: the add form; `"sell"`: the sell form; a leg id: its edit form.
  const [form, setForm] = useState<string | null>(null);
  const holding = priced.get(accountId);
  const sellButton = useRef<HTMLButtonElement>(null);
  const [backFromSell, setBackFromSell] = useState(false);
  // Back from the sell form, focus returns to the button that opened it (ADR-0093 §4).
  useEffect(() => {
    if (backFromSell && form === null) sellButton.current?.focus();
  }, [backFromSell, form]);
  const nameOf = (id: string) =>
    accounts.find((a) => a.id === id)?.name ?? "an account not on this device";
  const history = accountHistory(legs, accountId);

  if (form === "sell" && holding)
    return (
      <SellForm
        accountId={accountId}
        data={holding}
        onDone={() => {
          setBackFromSell(true);
          setForm(null);
        }}
      />
    );

  if (form !== null) {
    const leg = history.find((l) => l.id === form);
    return (
      <TransactionForm
        accountId={accountId}
        accounts={accounts}
        legs={legs}
        editing={leg ? { leg, other: counterpart(legs, leg) } : undefined}
        onDone={() => setForm(null)}
      />
    );
  }

  return (
    <section aria-label="Transactions" className="flex flex-col gap-3 text-sm">
      <p className="text-xs text-neutral-500">
        Recording money in or out doesn't change this account's value. Update
        the value on the account itself.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setForm("new")}
          className="rounded-md border border-neutral-300 px-3 py-2 font-medium dark:border-neutral-700"
        >
          Add transaction
        </button>
        {holding && holding.quantity !== "0" && (
          <button
            ref={sellButton}
            type="button"
            onClick={() => setForm("sell")}
            className="rounded-md border border-neutral-300 px-3 py-2 font-medium dark:border-neutral-700"
          >
            Record a sell
          </button>
        )}
      </div>
      <TransferSuggestions
        accountId={accountId}
        legs={legs}
        banks={banks}
        nameOf={nameOf}
      />
      {history.length === 0 ? (
        <p>No transactions yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-neutral-100 dark:divide-neutral-900">
          {history.map((l) => {
            const { kind, transferId, amount, date, description } = l.data;
            const other = counterpart(legs, l);
            const what =
              transferId === undefined
                ? kind === "in"
                  ? "Money in"
                  : "Money out"
                : other
                  ? `Transfer ${kind === "out" ? "to" : "from"} ${nameOf(other.data.accountId)}`
                  : "Transfer (other side missing)";
            return (
              <li key={l.id} className="flex items-center gap-2 py-2">
                <span className="flex flex-1 flex-col">
                  <span>{description ?? what}</span>
                  <span className="text-xs text-neutral-500">
                    {date}
                    {description ? ` · ${what}` : ""}
                  </span>
                </span>
                <span className="tabular-nums">
                  {kind === "in" ? "+" : "−"}
                  {formatINR(amount)}
                </span>
                <button
                  type="button"
                  aria-label={`Edit ${description ?? what} on ${date}`}
                  onClick={() => setForm(l.id)}
                  className="underline"
                >
                  Edit
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
