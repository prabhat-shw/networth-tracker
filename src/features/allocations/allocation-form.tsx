"use client";

import { useState } from "react";
import {
  type AllocationDraft,
  type AllocationProblem,
  readDrafts,
  remainder,
} from "@/domain/allocation-edit";
import { formatINR, type Paise } from "@/domain/money";
import { netWorthValue } from "@/domain/networth";
import type { AssetData } from "@/domain/records/asset";
import { type Allocation, FULL_BPS } from "@/domain/records/common";
import type { LiabilityData } from "@/domain/records/liability";
import { bpsToPercent, parsePercent, parseRupees } from "@/features/add/kinds";
import {
  useAssets,
  useGoals,
  useLiabilities,
  useRecordWriter,
  useValuations,
} from "@/features/sync/typed-records";

const field =
  "rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700";
const PROBLEM: Readonly<Record<AllocationProblem, string>> = {
  unreadable: "Check the amounts above.",
  overPercent: "Goals can't take more than 100%.",
  overValue: "Goals can't take more than this is worth.",
};

/** Goals in a stable order, each with its categorical colour (UX §2.2, §7). */
export function useGoalNames() {
  return useGoals().flatMap((e, i) =>
    e.result.status === "ok"
      ? [
          {
            id: e.id,
            name: e.result.value.name,
            colour: `var(--chart-${(i % 7) + 1})`,
          },
        ]
      : [],
  );
}

/** One readable asset or liability, at its household value now (priced on read). */
export function useEditable(recordId: string) {
  const assets = useAssets();
  const liabilities = useLiabilities();
  const valuations = useValuations();
  for (const [side, list] of [
    ["asset", assets],
    ["liability", liabilities],
  ] as const) {
    const e = list.find((x) => x.id === recordId);
    if (e?.result.status === "ok") {
      const data = e.result.value as AssetData | LiabilityData;
      const value = valuations.get(e.id)?.value ?? netWorthValue(data);
      const siblings = [...assets, ...liabilities].some(
        (x) =>
          x.id !== e.id &&
          x.result.status === "ok" &&
          x.result.value.kind === data.kind &&
          x.result.value.allocations.length > 0,
      );
      return { id: e.id, side, data, value, siblings };
    }
  }
  return null;
}

type Row = { goalId: string; mode: "percent" | "fixed"; input: string };
const paiseInput = (p: Paise) => String(p / 100);
const toDraft = (r: Row): AllocationDraft =>
  r.mode === "percent"
    ? { goalId: r.goalId, mode: "percent", bps: parsePercent(r.input) }
    : { goalId: r.goalId, mode: "fixed", amount: parseRupees(r.input) };

function startRows(list: readonly Allocation[], value: Paise, focus?: string) {
  const rows: Row[] = list.map((a) =>
    a.mode === "percent"
      ? { goalId: a.goalId, mode: "percent", input: bpsToPercent(a.bps) }
      : { goalId: a.goalId, mode: "fixed", input: paiseInput(a.amount) },
  );
  if (focus && !rows.some((r) => r.goalId === focus)) {
    const left = remainder(list, value).bps;
    rows.push({ goalId: focus, mode: "percent", input: bpsToPercent(left) });
  }
  // The goal the editor was opened from comes first (pre-scoped, #196).
  return rows.sort(
    (a, b) => Number(b.goalId === focus) - Number(a.goalId === focus),
  );
}

/** Switch a row between percent and fixed, keeping roughly the same money. */
function switched(r: Row, value: Paise): Partial<Row> {
  const d = toDraft(r);
  if (d.mode === "percent")
    return {
      mode: "fixed",
      input: paiseInput(Math.floor((value * (d.bps ?? 0)) / FULL_BPS)),
    };
  const bps =
    value > 0
      ? Math.min(Math.floor(((d.amount ?? 0) * FULL_BPS) / value), FULL_BPS)
      : 0;
  return { mode: "percent", input: bpsToPercent(bps) };
}

/** The editor's body: rows, Add goal tag, remainder chip and Save (UX.md §2.2, #196). */
export function EditorForm({
  recordId,
  focusGoalId,
  onDone,
}: {
  recordId: string;
  focusGoalId?: string;
  onDone: () => void;
}) {
  const record = useEditable(recordId);
  const goals = useGoalNames();
  const { save } = useRecordWriter();
  const known = new Set(goals.map((g) => g.id));
  const value = record?.value ?? 0;
  const [rows, setRows] = useState<Row[]>(() =>
    startRows(
      // A tag on a deleted goal is already Unallocated (ADR-0053); the editor drops it.
      (record?.data.allocations ?? []).filter((a) => known.has(a.goalId)),
      value,
      focusGoalId,
    ),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!record)
    return <p className="text-sm">This account isn't here any more.</p>;

  const nameOf = (id: string) => goals.find((g) => g.id === id)?.name ?? "";
  const result = readDrafts(rows.map(toDraft), value);
  const left = result.ok ? remainder(result.allocations, value) : null;
  const set = (goalId: string, patch: Partial<Row>) =>
    setRows(rows.map((r) => (r.goalId === goalId ? { ...r, ...patch } : r)));
  const unused = goals.filter((g) => !rows.some((r) => r.goalId === g.id));
  // Amber when this kind is tagged elsewhere but this one is left partly bare (UX §2.2).
  const amber = left !== null && left.paise > 0 && record.siblings;

  async function submit() {
    if (!result.ok || !record) return;
    setBusy(true);
    setError("");
    try {
      await save(
        record.side,
        { ...record.data, allocations: result.allocations } as never,
        record.id,
      );
      onDone();
    } catch {
      setError("Couldn't save. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-neutral-500">
        {record.data.name} · {formatINR(value)}
      </p>
      {rows.length === 0 && (
        <p className="text-sm">Not tagged to any goal yet.</p>
      )}
      {rows.map((r) => {
        const name = nameOf(r.goalId);
        const edit = (input: string) => set(r.goalId, { input });
        return (
          <fieldset key={r.goalId} className="flex flex-col gap-1">
            <legend className="font-medium">{name}</legend>
            <div className="flex items-center gap-2">
              {r.mode === "percent" ? (
                <>
                  <input
                    type="range"
                    aria-label={`Slider for ${name}`}
                    min={0}
                    max={100}
                    step={1}
                    value={(parsePercent(r.input) ?? 0) / 100}
                    onChange={(e) => edit(e.target.value)}
                    className="flex-1"
                  />
                  <input
                    aria-label={`Percent for ${name}`}
                    inputMode="decimal"
                    value={r.input}
                    onChange={(e) => edit(e.target.value)}
                    className={`${field} w-16 text-right`}
                  />
                  %
                </>
              ) : (
                <>
                  ₹
                  <input
                    aria-label={`Amount for ${name}`}
                    inputMode="decimal"
                    value={r.input}
                    onChange={(e) => edit(e.target.value)}
                    className={`${field} flex-1 text-right`}
                  />
                </>
              )}
              <button
                type="button"
                aria-label={`Untag ${name}`}
                onClick={() =>
                  setRows(rows.filter((x) => x.goalId !== r.goalId))
                }
              >
                ✕
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={r.mode === "fixed"}
                onChange={() => set(r.goalId, switched(r, value))}
              />
              Fixed amount (keeps this much whatever the balance)
            </label>
          </fieldset>
        );
      })}
      {unused.length > 0 && (
        <select
          aria-label="Add goal tag"
          value=""
          onChange={(e) =>
            e.target.value &&
            setRows([
              ...rows,
              {
                goalId: e.target.value,
                mode: "percent",
                input: bpsToPercent(left?.bps ?? 0),
              },
            ])
          }
          className={field}
        >
          <option value="">+ Add goal tag</option>
          {unused.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      )}
      {result.ok ? (
        <output
          aria-label="Remainder"
          className={`self-start rounded-full border px-2 py-0.5 text-xs ${
            amber
              ? "border-amber-500 text-amber-700 dark:text-amber-400"
              : "border-transparent bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
          }`}
        >
          Unallocated: {bpsToPercent(left?.bps ?? 0)}%
          {left && left.paise > 0 ? ` · ${formatINR(left.paise)}` : ""}
        </output>
      ) : (
        <p role="alert" className="text-sm text-red-600">
          {PROBLEM[result.problem]}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={!result.ok || busy}
        onClick={submit}
        className="self-end rounded-md bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
      >
        Save
      </button>
    </div>
  );
}
