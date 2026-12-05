"use client";

import Link from "next/link";
import type { GoalProjection } from "@/domain/goals/projection";
import {
  lockedUntil,
  suitability,
  type Warning,
} from "@/domain/goals/suitability";
import { formatINR } from "@/domain/money";
import { AllocationEditor } from "@/features/allocations/allocation-editor";
import { LensBar } from "@/features/lens/lens-bar";
import { GoalDialog } from "./goal-dialog";
import { GOAL_KIND_LABEL } from "./goal-kinds";
import {
  type Funding,
  type GoalView,
  Meter,
  ProjectionAlert,
  StatusBadge,
  useGoalBook,
} from "./goal-status";
import { card } from "./goals";

const MONTH = new Intl.DateTimeFormat("en-IN", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
/** `2027-12-15` → `Dec 2027`. */
const monthYear = (iso: string) => MONTH.format(new Date(`${iso}T00:00:00Z`));
const compact = (p: number) => formatINR(p, { compact: true });

/**
 * The projection in plain language (UX.md §3.7): where the current SIP lands by the target
 * year, how far that is from the inflated target, and the SIP that closes the gap.
 */
export function projectionNote(
  p: GoalProjection,
  sip: number,
  targetDate: string,
): string {
  const year = targetDate.slice(0, 4);
  const pace =
    sip > 0 ? `At ${formatINR(sip)}/mo` : "With nothing added each month";
  const gap = p.inflatedTarget - p.projected;
  const reach = `${pace} you'll reach about ${compact(p.projected)} by ${year}`;
  if (gap <= 0)
    return `${reach}, at or above the ${compact(p.inflatedTarget)} target.`;
  return `${reach}, ${compact(gap)} short of the ${compact(p.inflatedTarget)} target. ${
    sip > 0 ? "Raising the SIP" : "Investing"
  } ${formatINR(p.requiredMonthlySip)}/mo closes the gap.`;
}

function warningText(w: Warning, name: string, targetDate: string): string {
  switch (w.code) {
    case "volatileShortHorizon":
      return `${name} can fall sharply in a year, and this goal is under 3 years away. Consider something steadier.`;
    case "retirementLocked":
      return `${name} is locked until retirement, so it can't pay for this goal.`;
    case "locksPastTarget":
      return `${name} (matures ${monthYear(w.until)}) funds part of this goal, but your target date is ${monthYear(targetDate)}. Consider a more liquid instrument.`;
    case "illiquidEmergency":
      return `${name} is slow to turn into cash, which an emergency fund needs.`;
  }
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function FundingList({
  goalId,
  funding,
}: {
  goalId: string;
  funding: readonly Funding[];
}) {
  const more = `/accounts?untagged=1&goal=${goalId}`;
  if (funding.length === 0)
    return (
      <p className="text-sm text-neutral-500">
        Nothing funding this goal yet.{" "}
        <Link href={more} className="underline">
          Tag an account
        </Link>
      </p>
    );
  return (
    <>
      <ul className="flex flex-col divide-y divide-neutral-100 text-sm dark:divide-neutral-900">
        {funding.map((f) => (
          <li key={f.recordId} className="flex flex-col gap-1 py-2">
            <span className="flex justify-between gap-2">
              <Link href={`/accounts?bucket=${f.bucket}`} className="underline">
                {f.name}
              </Link>
              <span className="tabular-nums">
                {f.side === "liability" ? "−" : ""}
                {formatINR(f.claim)}
              </span>
            </span>
            <AllocationEditor
              recordId={f.recordId}
              label={`Edit allocation for ${f.name}`}
              focusGoalId={goalId}
            />
          </li>
        ))}
      </ul>
      <Link href={more} className="text-sm underline">
        Tag more accounts
      </Link>
    </>
  );
}

function Detail({ goal, today }: { goal: GoalView; today: string }) {
  const { id, data, projection, funding } = goal;
  const sip = data.monthlyContribution ?? 0;
  const names = new Map(funding.map((f) => [f.recordId, f.name]));
  const warnings = suitability(
    data,
    funding.flatMap((f) =>
      f.asset
        ? [
            {
              recordId: f.recordId,
              kind: f.asset.kind,
              claim: f.claim,
              lockedUntil: lockedUntil(f.asset),
            },
          ]
        : [],
    ),
    today,
  );
  return (
    <section
      aria-label={data.name}
      className="grid w-full gap-4 lg:grid-cols-[1fr_20rem]"
    >
      <div className="flex flex-col gap-4">
        <div className={card}>
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-lg font-semibold">{data.name}</h2>
            {typeof projection !== "string" && (
              <StatusBadge status={projection.status} />
            )}
          </div>
          <span className="text-xs text-neutral-500">
            {GOAL_KIND_LABEL[data.kind]} · target in today's money{" "}
            {formatINR(data.targetAmount)}
          </span>
          {typeof projection === "string" ? (
            <ProjectionAlert error={projection} />
          ) : (
            <>
              <Meter bps={projection.progressBps} />
              <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat
                  label="Shortfall"
                  value={formatINR(projection.shortfall)}
                />
                <Stat
                  label="Needs each month"
                  value={formatINR(projection.requiredMonthlySip)}
                />
                <Stat label="Target date" value={monthYear(data.targetDate)} />
                <Stat label="Priority" value={String(data.priority)} />
              </dl>
              <p className="mt-2 text-sm">
                {projectionNote(projection, sip, data.targetDate)}
              </p>
            </>
          )}
          <div className="mt-2">
            <GoalDialog label="Edit goal" editing={{ id, data }} />
          </div>
        </div>
        {warnings.map((w) => (
          <p
            key={`${w.code}-${w.recordId}`}
            role="alert"
            className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950"
          >
            <span aria-hidden>⚠ </span>
            {warningText(
              w,
              names.get(w.recordId) ?? "An account",
              data.targetDate,
            )}
          </p>
        ))}
      </div>
      <section aria-label="Funding" className={card}>
        <h3 className="font-medium">Funding</h3>
        <FundingList goalId={id} funding={funding} />
      </section>
    </section>
  );
}

/**
 * Goal detail (UX.md §3.7, #195): meter, stat row, plain-language projection, suitability
 * alerts and the accounts funding it. Desktop puts funding in a side column.
 */
export function GoalDetail({ id }: { id: string }) {
  const { goals, today } = useGoalBook();
  const goal = goals.find((g) => g.id === id);
  return (
    <div className="flex w-full flex-col gap-4">
      <LensBar />
      {goal ? (
        <Detail goal={goal} today={today} />
      ) : (
        <p className="text-sm">
          This goal isn't here. It may have been deleted, or not synced yet.{" "}
          <Link href="/goals" className="underline">
            All goals
          </Link>
        </p>
      )}
    </div>
  );
}
