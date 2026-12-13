"use client";

import { useId, useState } from "react";
import { istDate } from "@/domain/estimates/calendar";
import {
  latestUnitPrice,
  pendingTranches,
  recordVests,
  type Tranche,
} from "@/domain/estimates/vest-lots";
import { rsuSplit } from "@/domain/estimates/vesting";
import { type Paise, parseRupees } from "@/domain/money";
import type { AssetData } from "@/domain/records/asset";
import { formatUnits, sumUnits } from "@/domain/units";
import { useModal } from "@/features/dialog/use-modal";
import { shortDate } from "@/features/prices/price-caption";
import { useUniverses } from "@/features/sync/sync-provider";
import { useRecordWriter } from "@/features/sync/typed-records";

type Rsu = Extract<AssetData, { kind: "rsu" }>;

/** Paise as typed rupees, without float maths: 14_386_13 → "14386.13". */
const rupeesInput = (p: Paise) =>
  `${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`;

const longDate = (iso: string) => `${shortDate(iso)} ${iso.slice(0, 4)}`;

/**
 * An RSU's notes under its name (#298, #312): "N unvested · not counted" (never in net worth,
 * UX §4.2) and, when the grant has vested units its lots don't hold, "Record N vested".
 */
export function RsuNotes({ id, data }: { id: string; data: Rsu }) {
  const today = istDate(new Date());
  const { unvested } = rsuSplit(data, today);
  const pending = pendingTranches(data, today);
  return (
    <>
      {unvested !== "0" && (
        <span className="block text-xs text-neutral-500">
          {unvested} unvested · not counted
        </span>
      )}
      {pending.length > 0 && (
        <RecordVested id={id} data={data} pending={pending} />
      )}
    </>
  );
}

/**
 * "Record N vested" and its confirm sheet (ADR-0119): one row per vest date with its units
 * and a per-unit cost the user types from the vest confirmation, prefilled with the latest
 * price. Confirm writes one lot per row; cancel writes nothing.
 */
function RecordVested({
  id,
  data,
  pending,
}: {
  id: string;
  data: Rsu;
  pending: Tranche[];
}) {
  const { dialog, opener, open, show, hide, handleClose } = useModal();
  const titleId = useId();
  const units = formatUnits(sumUnits(pending));
  return (
    <>
      <button
        ref={opener}
        type="button"
        onClick={show}
        className="block text-xs underline"
      >
        Record {units} vested
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={handleClose}
        className="m-0 mt-auto max-h-[90dvh] w-full max-w-none rounded-t-xl bg-white p-4 text-neutral-900 backdrop:bg-black/40 sm:m-auto sm:max-w-lg sm:rounded-xl dark:bg-neutral-900 dark:text-neutral-100"
      >
        {open && (
          <div className="flex flex-col gap-4">
            <h2 id={titleId} className="text-lg font-semibold">
              Record {units} vested
            </h2>
            <VestForm id={id} data={data} pending={pending} onDone={hide} />
          </div>
        )}
      </dialog>
    </>
  );
}

function VestForm({
  id,
  data,
  pending,
  onDone,
}: {
  id: string;
  data: Rsu;
  pending: Tranche[];
  onDone: () => void;
}) {
  const universes = useUniverses();
  const { save } = useRecordWriter();
  const [inputs, setInputs] = useState(() => {
    const latest = latestUnitPrice(data, universes);
    return pending.map(() => (latest === undefined ? "" : rupeesInput(latest)));
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const costs = inputs.map(parseRupees);

  async function confirm() {
    if (costs.some((c) => c === null)) {
      setError("Enter each vest's cost per unit in rupees.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const vests = pending.map((t, i) => ({
        ...t,
        perUnit: costs[i] as Paise,
      }));
      await save("asset", recordVests(data, vests), id);
      onDone();
    } catch {
      setError("Couldn't save. Try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <p className="text-sm text-neutral-500">
        Each vest becomes a tax lot. Its cost is the market value per unit on
        the vest date, in rupees, from your employer's vest confirmation. The
        latest price is filled in.
      </p>
      <ul className="flex flex-col gap-3">
        {pending.map((t, i) => (
          <li
            key={t.date}
            className="grid grid-cols-2 items-center gap-x-3 gap-y-1 sm:grid-cols-[1fr_auto_10rem]"
          >
            <span className="text-sm font-medium">{longDate(t.date)}</span>
            <span className="text-right text-sm tabular-nums sm:text-left">
              {t.quantity} units
            </span>
            <label className="col-span-2 flex items-center gap-2 text-sm sm:col-span-1">
              <span className="sm:sr-only">Cost per unit ₹</span>
              <input
                inputMode="decimal"
                aria-label={`Cost per unit on ${longDate(t.date)}`}
                value={inputs[i]}
                onChange={(e) =>
                  setInputs((v) =>
                    v.map((x, j) => (j === i ? e.target.value : x)),
                  )
                }
                className="w-full rounded-md border border-neutral-300 px-2 py-1 text-right tabular-nums dark:border-neutral-700"
              />
            </label>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onDone}
          className="rounded-md px-3 py-1.5 text-sm"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={busy}
          className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
        >
          Record
        </button>
      </div>
    </>
  );
}
