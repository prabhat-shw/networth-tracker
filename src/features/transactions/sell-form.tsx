"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { formatINR, parseRupees } from "@/domain/money";
import { type PricedAsset, planSell, type SellProblem } from "@/domain/sell";
import { readQuantity } from "@/domain/units";
import { today } from "@/features/add/kinds";
import { useRecordWriter } from "@/features/sync/typed-records";

const field =
  "rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700";
const button =
  "rounded-md border border-neutral-300 px-3 py-2 font-medium disabled:opacity-50 dark:border-neutral-700";

const signed = (p: number) => `${p < 0 ? "−" : ""}${formatINR(Math.abs(p))}`;

/**
 * Record a sell on a priced holding (#266, ADR-0105): units, date and proceeds. A live
 * preview shows the lots FIFO consumes and the estimated gain; Save writes the holding (units,
 * value and lots reduced) and an `out` leg for the proceeds.
 */
export function SellForm({
  accountId,
  data,
  onDone,
}: {
  accountId: string;
  data: PricedAsset;
  onDone: () => void;
}) {
  const { save } = useRecordWriter();
  const [units, setUnits] = useState("");
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const quantity = readQuantity(units);
  const paise = parseRupees(amount);
  const priced = paise !== null && paise > 0;
  // Planned as soon as units and date are typed, so an oversell shows before the proceeds.
  const draft =
    quantity !== null && date
      ? planSell(data, accountId, {
          units: quantity,
          date,
          amount: priced ? paise : 1,
        })
      : undefined;
  const plan = priced ? draft : undefined;
  const problem = draft && !draft.ok ? draft.problem : undefined;
  const PROBLEM: Record<SellProblem, string> = {
    noUnits: "Enter how many units you sold.",
    oversell: `You hold ${data.quantity} units; you can't sell more.`,
    beforeBought: "The sell date is before those units were bought.",
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!plan?.ok) return;
    setBusy(true);
    setError("");
    try {
      await save("asset", plan.data, accountId);
      await save("transaction", plan.leg, crypto.randomUUID());
      onDone();
    } catch {
      setError("Couldn't save. Try again.");
      setBusy(false);
    }
  }

  const gain = plan?.ok ? plan.parts.reduce((t, p) => t + p.gain, 0) : 0;
  return (
    <form
      onSubmit={submit}
      aria-label="Record a sell"
      className="flex flex-col gap-3 text-sm"
    >
      <p className="text-xs text-neutral-500">
        Holding {data.quantity} units. The oldest units are sold first (FIFO).
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          Units sold
          <input
            ref={first}
            inputMode="decimal"
            required
            value={units}
            onChange={(e) => setUnits(e.target.value)}
            aria-invalid={units !== "" && (quantity === null || !!problem)}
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
          Proceeds ₹
          <input
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={amount !== "" && (paise === null || paise <= 0)}
            className={field}
          />
        </label>
      </div>
      {problem && units !== "" && (
        <p className="text-amber-700 dark:text-amber-300">{PROBLEM[problem]}</p>
      )}
      {plan?.ok && (
        <section
          aria-label="Sell preview"
          aria-live="polite"
          className="flex flex-col gap-1 rounded-md bg-neutral-50 p-2 text-xs dark:bg-neutral-800"
        >
          <p>
            Leaves {plan.data.quantity} units
            {plan.soldOut ? " (sold out; the holding stays at ₹0)" : ""}.
          </p>
          {plan.parts.length === 0 ? (
            <p>No tax lots on this holding, so no gain estimate.</p>
          ) : (
            <>
              <ul className="flex flex-col gap-0.5 tabular-nums">
                {plan.parts.map((p) => (
                  <li key={`${p.acquired}:${p.quantity}`}>
                    {p.quantity} units bought {p.acquired}: cost{" "}
                    {formatINR(p.cost)}, {p.term} term gain {signed(p.gain)}
                  </li>
                ))}
              </ul>
              {plan.estimated && (
                <p className="font-medium">
                  Estimated realised gain: {signed(gain)}. An estimate, not tax
                  advice.
                </p>
              )}
            </>
          )}
        </section>
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!plan?.ok || busy} className={button}>
          Save sell
        </button>
        <button type="button" onClick={onDone} className={button}>
          Cancel
        </button>
      </div>
    </form>
  );
}
