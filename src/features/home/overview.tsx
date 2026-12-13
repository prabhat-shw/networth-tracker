"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Area, AreaChart, ResponsiveContainer, YAxis } from "recharts";
import {
  type CompositionSource,
  composition,
  nudges,
  revalueDue,
  type Trend,
  trend,
} from "@/domain/dashboard";
import { formatINR, type Paise } from "@/domain/money";
import { netWorthValue } from "@/domain/networth";
import { ASSET_PLACEMENT, type Bucket } from "@/domain/records/catalogue";
import { BUCKET_LABEL } from "@/features/add/kinds";
import { useGoalBook } from "@/features/goals/goal-status";
import { useLens } from "@/features/lens/lens-bar";
import { useAssets, useValuations } from "@/features/sync/typed-records";
import { BUCKET_SLOT } from "@/features/timeline/breakdown";
import { slotColour, useSeries } from "@/features/timeline/timeline";

/**
 * Everything Home draws beside the hero (UX.md §3.2, #194), in the device's lens: the trend
 * from the snapshots plus today, composition by bucket, and the ranked nudges. Goals come
 * from the Goals screen's book, so a nudge and a card never disagree (ADR-0073).
 */
export function useOverview() {
  const { series } = useSeries();
  const { id, lens } = useLens();
  const assets = useAssets();
  const valuations = useValuations();
  const book = useGoalBook();
  return useMemo(() => {
    const parts: CompositionSource[] = assets.flatMap((e) =>
      e.result.status === "ok"
        ? [
            {
              bucket: ASSET_PLACEMENT[e.result.value.kind].bucket,
              value:
                valuations.get(e.id)?.value ?? netWorthValue(e.result.value),
              includeInNetWorth: e.result.value.includeInNetWorth,
              owners: e.result.value.owners,
            },
          ]
        : [],
    );
    return {
      trend: trend(series, id, book.today),
      composition: composition(parts, lens),
      nudges: nudges({
        unallocated: book.unallocated,
        goals: book.goals.map((g) => ({
          id: g.id,
          name: g.data.name,
          priority: g.data.priority,
          projection: g.projection,
        })),
        prices: book.prices,
        revalue: revalueDue(
          assets.flatMap((e) =>
            e.result.status === "ok"
              ? [{ id: e.id, data: e.result.value }]
              : [],
          ),
          lens,
          book.today,
        ),
      }),
    };
  }, [series, id, lens, assets, valuations, book]);
}

const DATE = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const dayMonth = (iso: string) => DATE.format(new Date(`${iso}T00:00:00Z`));

/** `▲ +₹1,79,000 this month`: icon, sign and colour together (UX.md §6.2). */
export function Delta({ delta }: { delta: Trend["delta"] }) {
  if (!delta) return null;
  const { amount } = delta;
  const icon = amount > 0 ? "▲ +" : amount < 0 ? "▼ " : "";
  const tone =
    amount > 0
      ? "text-emerald-700 dark:text-emerald-400"
      : amount < 0
        ? "text-red-700 dark:text-red-400"
        : "text-neutral-500";
  return (
    <p className={`text-sm tabular-nums ${tone}`}>
      {icon}
      {formatINR(amount)}{" "}
      {delta.month ? "this month" : `since ${dayMonth(delta.since)}`}
    </p>
  );
}

const card =
  "flex w-full flex-col gap-2 rounded-lg border border-neutral-200 p-4 text-left dark:border-neutral-800";

/** The 12-month sparkline; tap → the timeline. Hidden honestly with fewer than two points. */
export function Sparkline({ points }: { points: Trend["points"] }) {
  if (points.length < 2)
    return (
      <section aria-label="Trend" className={card}>
        <p className="text-sm text-neutral-500">
          Your trend starts after two check-ins.
        </p>
        <Link href="/networth" className="text-sm underline">
          See it over time
        </Link>
      </section>
    );
  const colour = slotColour(1);
  return (
    <section aria-label="Trend" className={card}>
      <Link
        href="/networth"
        aria-label="Last 12 months: see it over time"
        className="block h-14 w-full"
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={points}
            margin={{ top: 2, right: 0, bottom: 2, left: 0 }}
          >
            <YAxis hide domain={["dataMin", "dataMax"]} />
            <Area
              dataKey="net"
              stroke={colour}
              fill={colour}
              fillOpacity={0.15}
              strokeWidth={2}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </Link>
      <span className="text-xs text-neutral-500">Last 12 months</span>
    </section>
  );
}

const accountsFor = (b: Bucket) => `/accounts?bucket=${b}`;

/** Assets by bucket as one stacked bar with a text legend; any part opens Accounts filtered. */
export function CompositionBar({
  parts,
}: {
  parts: { bucket: Bucket; amount: Paise }[];
}) {
  if (parts.length === 0) return null;
  const total = parts.reduce((t, p) => t + p.amount, 0);
  return (
    <section aria-label="Assets by type" className={card}>
      <h2 className="text-sm font-medium">Assets by type</h2>
      <div aria-hidden className="flex h-3 w-full overflow-hidden rounded-full">
        {parts.map((p) => (
          <Link
            key={p.bucket}
            href={accountsFor(p.bucket)}
            tabIndex={-1}
            className="h-full"
            style={{
              width: `${(p.amount / total) * 100}%`,
              background: `var(--chart-${BUCKET_SLOT[p.bucket]})`,
            }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {parts.map((p) => (
          <li key={p.bucket}>
            <Link
              href={accountsFor(p.bucket)}
              className="flex items-center gap-1 hover:underline"
            >
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-sm"
                style={{ background: `var(--chart-${BUCKET_SLOT[p.bucket]})` }}
              />
              {BUCKET_LABEL[p.bucket]}{" "}
              <span className="tabular-nums text-neutral-500">
                {formatINR(p.amount, { compact: true })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
