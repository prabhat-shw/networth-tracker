"use client";

import Link from "next/link";
import { formatINR } from "@/domain/money";
import { LensBar } from "@/features/lens/lens-bar";
import { PriceCaption } from "@/features/prices/price-caption";
import { GoalDialog } from "./goal-dialog";
import { goalHref } from "./goal-href";
import { GOAL_KIND_LABEL } from "./goal-kinds";
import {
  type GoalView,
  Meter,
  ProjectionAlert,
  StatusBadge,
  useGoalBook,
} from "./goal-status";

export const card =
  "flex flex-col gap-1 rounded-lg border p-4 text-left text-sm border-neutral-200 dark:border-neutral-800";

/** `Needs ₹42,300/mo · has ₹9,000` (UX.md §3.6); "on track" when nothing more is needed. */
function SipLine({ goal }: { goal: GoalView }) {
  if (typeof goal.projection === "string") return null;
  const has = goal.data.monthlyContribution ?? 0;
  const needs = goal.projection.requiredMonthlySip;
  return (
    <span className="text-xs text-neutral-600 tabular-nums dark:text-neutral-400">
      {needs === 0
        ? "Already enough earmarked"
        : `Needs ${formatINR(needs)}/mo`}
      {" · "}
      {has > 0 ? `has ${formatINR(has)}` : "no SIP set"}
    </span>
  );
}

function GoalCard({ goal }: { goal: GoalView }) {
  const { id, data, projection } = goal;
  return (
    <li className={card}>
      <div className="flex items-start justify-between gap-2">
        <GoalDialog label={data.name} editing={{ id, data }} />
        {typeof projection !== "string" && (
          <StatusBadge status={projection.status} />
        )}
      </div>
      <span className="text-xs text-neutral-500">
        {GOAL_KIND_LABEL[data.kind]} · priority {data.priority}
      </span>
      {typeof projection === "string" ? (
        <ProjectionAlert error={projection} />
      ) : (
        <>
          <Meter bps={projection.progressBps} />
          <span className="tabular-nums">
            {formatINR(goal.earmarked)} of{" "}
            {formatINR(projection.inflatedTarget)} (
            {data.targetDate.slice(0, 4)})
          </span>
          <SipLine goal={goal} />
        </>
      )}
      <Link href={goalHref(id)} className="self-start text-xs underline">
        Details
      </Link>
    </li>
  );
}

/**
 * Goals (UX.md §3.6, ADR-0060) in the device's lens (ADR-0071 §1). Each card has its status
 * (icon + word), a meter against the inflated target and the SIP it needs against the SIP it
 * has (#195). The amount line follows the lens; status and meter are the goal's own
 * (ADR-0073). Unallocated is a dashed, goal-shaped card so it reads as "not yet a goal".
 */
export function Goals() {
  const book = useGoalBook();
  const { goals, unreadable, unallocated, earmarked, prices } = book;
  return (
    <section aria-label="Goals" className="flex w-full flex-col gap-4">
      <LensBar />
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-neutral-500">
          {formatINR(earmarked)} earmarked of{" "}
          {formatINR(earmarked + unallocated)} net worth
          {prices.asOf && (
            <>
              {" · "}
              <PriceCaption
                asOf={prices.asOf}
                stale={prices.stale}
                prefix="Prices "
              />
            </>
          )}
        </p>
        <GoalDialog />
      </div>
      {unreadable > 0 && (
        <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
          {unreadable === 1
            ? "1 goal couldn't be read."
            : `${unreadable} goals couldn't be read.`}
        </p>
      )}
      {goals.length === 0 && (
        <p className="text-sm">
          No goals yet. Money you haven't earmarked shows as Unallocated.
        </p>
      )}
      <ul className="grid gap-3 sm:grid-cols-3">
        {goals.map((g) => (
          <GoalCard key={g.id} goal={g} />
        ))}
        {(book.hasNetWorth || goals.length > 0) && (
          <li
            aria-label="Unallocated"
            className={`${card} border-dashed text-neutral-600 dark:text-neutral-400`}
          >
            <span className="font-medium">Unallocated</span>
            <span className="tabular-nums">{formatINR(unallocated)}</span>
            <Link href="/accounts?untagged=1" className="text-xs underline">
              Not earmarked yet. Tag it to a goal
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}
