"use client";

import Link from "next/link";
import { useState } from "react";
import type { Nudge } from "@/domain/dashboard";
import { formatINR } from "@/domain/money";
import { editOnAccounts } from "@/features/insights/snapshot-cards";
import { shortDate } from "@/features/prices/price-caption";

function Body({ nudge }: { nudge: Nudge }) {
  switch (nudge.kind) {
    case "unallocated":
      return (
        <>
          {formatINR(nudge.amount, { compact: true })} isn't earmarked to a
          goal.{" "}
          <Link href="/goals" className="underline">
            See goals
          </Link>
        </>
      );
    case "goal":
      return (
        <>
          {nudge.status === "targetPassed"
            ? `${nudge.name}: its target date has passed.`
            : `${nudge.name} is ${nudge.status === "atRisk" ? "at risk" : "off track"}.`}
          {nudge.requiredMonthlySip !== undefined &&
            ` ${formatINR(nudge.requiredMonthlySip)}/mo gets it on track.`}{" "}
          <Link href="/goals" className="underline">
            Review
          </Link>
        </>
      );
    case "revalue":
      return (
        <>
          {nudge.name} was last valued on {shortDate(nudge.asOf)}{" "}
          {nudge.asOf.slice(0, 4)}
          {nudge.more > 0 &&
            `, and ${nudge.more} more ${nudge.more === 1 ? "value is" : "values are"} over a year old`}
          .{" "}
          <Link href={editOnAccounts(nudge.id)} className="underline">
            Update it
          </Link>
        </>
      );
    case "stale":
      return <>Prices are stale: the latest is from {shortDate(nudge.asOf)}.</>;
  }
}

/**
 * Nudges (UX.md §3.2), already ranked and capped. A phone shows the top one and "N more" so
 * Home fits one screen (#34); the desktop rail shows them all. Text and icon, not colour alone.
 */
export function Nudges({ items }: { items: readonly Nudge[] }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const rest = items.length - 1;
  return (
    <aside aria-label="Nudges" className="flex w-full flex-col gap-2 text-left">
      <ul className="flex flex-col gap-2">
        {items.map((n, i) => (
          <li
            key={n.kind === "goal" ? n.goalId : n.kind}
            className={`rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950 ${
              i > 0 && !all ? "hidden lg:block" : ""
            }`}
          >
            <span aria-hidden>⚠ </span>
            <Body nudge={n} />
          </li>
        ))}
      </ul>
      {rest > 0 && !all && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="self-start text-sm underline lg:hidden"
        >
          {rest} more
        </button>
      )}
    </aside>
  );
}
