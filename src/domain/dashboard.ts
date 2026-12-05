/**
 * Home's derived figures (UX.md §3.2, #194). Pure: the month delta and the 12-month trend
 * from the timeline series (ADR-0071 §2), composition by bucket in a lens (ADR-0055), and
 * the ranked, capped nudges. Every amount is paise.
 */

import type { GoalError, GoalProjection } from "./goals/projection";
import type { Paise } from "./money";
import { type Lens, lensAmount, type Owner } from "./networth";
import { BUCKETS, type Bucket } from "./records/catalogue";
import type { SnapshotData } from "./records/snapshot";
import { inRange, lensNet, rangeStart } from "./timeline";

export interface Trend {
  /** The last 12 months, oldest first, one point per real date. */
  points: { date: string; net: Paise }[];
  /** Latest − baseline; absent with fewer than two points (never a made-up zero). */
  delta?: {
    amount: Paise;
    /** The baseline's date. */
    since: string;
    /** True when the baseline is a month or more back, so "this month" is honest. */
    month: boolean;
  };
}

/**
 * The trend in a lens. The delta's baseline is the last point on or before a month ago; when
 * history is younger than that, the oldest point, and `month` is false.
 */
export function trend(
  series: readonly SnapshotData[],
  lens: string,
  today: string,
): Trend {
  const points = inRange(series, "1Y", today).map((p) => ({
    date: p.date,
    net: lensNet(p, lens),
  }));
  const latest = series.at(-1);
  if (series.length < 2 || !latest) return { points };
  const monthAgo = rangeStart("1M", today);
  const before = series.filter((p) => p.date <= monthAgo).at(-1);
  const base = before ?? series[0];
  if (base === latest) return { points };
  return {
    points,
    delta: {
      amount: lensNet(latest, lens) - lensNet(base, lens),
      since: base.date,
      month: before !== undefined,
    },
  };
}

export interface CompositionSource {
  bucket: Bucket;
  /** Valued now. */
  value: Paise;
  includeInNetWorth: boolean;
  owners: readonly Owner[];
}

/** Assets in net worth by bucket, in catalogue order, the lens's share, zero buckets dropped. */
export function composition(
  assets: readonly CompositionSource[],
  lens: Lens,
): { bucket: Bucket; amount: Paise }[] {
  const sums = new Map<Bucket, Paise>();
  for (const a of assets) {
    if (!a.includeInNetWorth) continue;
    const part = lensAmount(a.value, a.owners, lens);
    sums.set(a.bucket, (sums.get(a.bucket) ?? 0) + part);
  }
  return BUCKETS.flatMap((bucket) => {
    const amount = sums.get(bucket) ?? 0;
    return amount > 0 ? [{ bucket, amount }] : [];
  });
}

export const MAX_NUDGES = 3;

export type Nudge =
  | { kind: "unallocated"; amount: Paise }
  | {
      kind: "goal";
      goalId: string;
      name: string;
      status: "atRisk" | "offTrack" | "targetPassed";
      /** What a month must add to get back on track; absent once the date has passed. */
      requiredMonthlySip?: Paise;
    }
  | { kind: "stale"; asOf: string };

export interface NudgeGoal {
  id: string;
  name: string;
  priority: number;
  projection: GoalProjection | GoalError;
}

const SEVERITY = { targetPassed: 0, offTrack: 1, atRisk: 2 } as const;

/**
 * Most important first (UX.md §3.2): Unallocated money, then goals in trouble (by priority,
 * then severity), then stale prices. Capped at `MAX_NUDGES`, so a calm month shows none.
 */
export function nudges(input: {
  unallocated: Paise;
  goals: readonly NudgeGoal[];
  prices: { asOf?: string; stale: boolean };
}): Nudge[] {
  const out: Nudge[] = [];
  if (input.unallocated > 0)
    out.push({ kind: "unallocated", amount: input.unallocated });
  const troubled = input.goals.flatMap((g): (Nudge & { p: number })[] => {
    const p = g.priority;
    if (g.projection === "targetPassed")
      return [
        { kind: "goal", goalId: g.id, name: g.name, status: "targetPassed", p },
      ];
    if (g.projection.status === "onTrack") return [];
    return [
      {
        kind: "goal",
        goalId: g.id,
        name: g.name,
        status: g.projection.status,
        requiredMonthlySip: g.projection.requiredMonthlySip,
        p,
      },
    ];
  });
  troubled.sort(
    (a, b) =>
      a.p - b.p ||
      (a.kind === "goal" && b.kind === "goal"
        ? SEVERITY[a.status] - SEVERITY[b.status]
        : 0),
  );
  for (const { p: _, ...n } of troubled) out.push(n);
  if (input.prices.stale && input.prices.asOf)
    out.push({ kind: "stale", asOf: input.prices.asOf });
  return out.slice(0, MAX_NUDGES);
}
