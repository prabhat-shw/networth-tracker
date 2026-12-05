"use client";

import Link from "next/link";
import { useState } from "react";
import { tagRemainder } from "@/domain/allocation-edit";
import { unallocatedOf } from "@/domain/earmarks";
import { formatINR } from "@/domain/money";
import { netWorthValue } from "@/domain/networth";
import type { AssetData } from "@/domain/records/asset";
import type { LiabilityData } from "@/domain/records/liability";
import { useLens } from "@/features/lens/lens-bar";
import {
  useAssets,
  useLiabilities,
  useRecordWriter,
  useValuations,
} from "@/features/sync/typed-records";
import { AllocationEditor } from "./allocation-editor";
import { useGoalNames } from "./allocation-form";

const field =
  "rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700";

/**
 * Bulk tagging (UX.md §2.2, #196): every account with untagged money, each with an inline
 * "Tag to…" that hands all of its untagged part to one goal. Opened from the Unallocated
 * card; `goalId` (from goal detail) offers that goal as a one-tap button on every row.
 */
export function BulkTag({ goalId }: { goalId?: string }) {
  const assets = useAssets();
  const liabilities = useLiabilities();
  const valuations = useValuations();
  const goals = useGoalNames();
  const { lens } = useLens();
  const { save } = useRecordWriter();
  const [error, setError] = useState("");
  const known = new Set(goals.map((g) => g.id));
  const focus = goals.find((g) => g.id === goalId);

  const rows = (
    [
      ["asset", assets],
      ["liability", liabilities],
    ] as const
  ).flatMap(([side, list]) =>
    list.flatMap((e) => {
      if (e.result.status !== "ok") return [];
      const data = e.result.value as AssetData | LiabilityData;
      if (!data.includeInNetWorth) return [];
      if (
        lens !== "household" &&
        !data.owners.some((o) => o.memberId === lens.memberId && o.shareBps > 0)
      )
        return [];
      const value = valuations.get(e.id)?.value ?? netWorthValue(data);
      // Tags on a deleted goal count as Unallocated (ADR-0053), so they are replaced here.
      const allocations = data.allocations.filter((a) => known.has(a.goalId));
      const untagged = unallocatedOf({
        side,
        value,
        includeInNetWorth: true,
        allocations,
        owners: data.owners,
      });
      return untagged > 0
        ? [{ id: e.id, side, data, value, allocations, untagged }]
        : [];
    }),
  );

  if (goals.length === 0)
    return (
      <p className="text-sm">
        No goals yet.{" "}
        <Link href="/goals" className="underline">
          Add a goal
        </Link>{" "}
        to tag money to it.
      </p>
    );

  async function tag(row: (typeof rows)[number], to: string) {
    setError("");
    try {
      await save(
        row.side,
        {
          ...row.data,
          allocations: tagRemainder(row.allocations, row.value, to),
        } as never,
        row.id,
      );
    } catch {
      setError(`Couldn't tag ${row.data.name}. Try again.`);
    }
  }

  return (
    <section aria-label="Untagged accounts" className="flex flex-col gap-3">
      <p className="text-sm text-neutral-500">
        Accounts with money not earmarked to a goal. Tagging hands all of the
        untagged part to the goal; fine-tune it from the account's allocation.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-sm">
          Everything is tagged to a goal.{" "}
          <Link href="/goals" className="underline">
            Back to goals
          </Link>
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-neutral-100 dark:divide-neutral-900">
          {rows.map((r) => (
            <li
              key={r.id}
              aria-label={r.data.name}
              className="flex flex-wrap items-center gap-2 py-2 text-sm"
            >
              <span className="flex min-w-40 flex-1 flex-col">
                <span className="font-medium">{r.data.name}</span>
                <span className="text-xs text-neutral-500 tabular-nums">
                  {r.side === "liability" ? "−" : ""}
                  {formatINR(r.untagged)} untagged of {formatINR(r.value)}
                </span>
              </span>
              {focus && (
                <button
                  type="button"
                  onClick={() => tag(r, focus.id)}
                  className="rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700"
                >
                  Tag to {focus.name}
                </button>
              )}
              <select
                aria-label={`Tag ${r.data.name} to…`}
                value=""
                onChange={(e) => e.target.value && tag(r, e.target.value)}
                className={field}
              >
                <option value="">Tag to…</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <AllocationEditor
                recordId={r.id}
                label={`Edit allocation for ${r.data.name}`}
                focusGoalId={focus?.id}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
