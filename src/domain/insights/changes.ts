/**
 * Insights cards on what moved and what to trust (UX.md §3.10, §11.8, #200, ADR-0078): what
 * changed this month, by bucket from the snapshots, and data hygiene, ranked by age × share.
 * Household figures, pure; money is integer paise.
 */
import type { Paise } from "../money";
import { BUCKETS, type Bucket } from "../records/catalogue";
import type { SnapshotData } from "../records/snapshot";
import { rangeStart } from "../timeline";
import type { Holding } from "./shape";
import { shareBps } from "./shape";
import { shiftMonths } from "./this-year";

// ── What changed this month ────────────────────────────────────────────────

/** A bucket's assets, or `liabilities` (signed as its effect on net worth). */
export type ChangeLine = Bucket | "liabilities";

export type MonthChange =
  | { status: "tooEarly"; readyOn: string | null }
  | {
      status: "ok";
      since: string;
      /** Non-zero lines, largest move first; they sum to `net`. */
      lines: { line: ChangeLine; amount: Paise }[];
      net: Paise;
    };

/**
 * Latest point against the last one on or before a month ago (Home's baseline, ADR-0072).
 * Snapshots keep buckets, not holdings, so a line is a bucket.
 */
export function monthChange(
  series: readonly SnapshotData[],
  today: string,
): MonthChange {
  const latest = series.at(-1);
  const base = series.filter((p) => p.date <= rangeStart("1M", today)).at(-1);
  if (!latest || !base || base === latest)
    return {
      status: "tooEarly",
      readyOn: series[0] ? shiftMonths(series[0].date, 1) : null,
    };
  const lines: { line: ChangeLine; amount: Paise }[] = BUCKETS.map((b) => ({
    line: b,
    amount: (latest.buckets[b] ?? 0) - (base.buckets[b] ?? 0),
  }));
  lines.push({
    line: "liabilities",
    amount: base.household.liabilities - latest.household.liabilities,
  });
  return {
    status: "ok",
    since: base.date,
    lines: lines
      .filter((l) => l.amount !== 0)
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)),
    net: latest.household.net - base.household.net,
  };
}

// ── Data hygiene ───────────────────────────────────────────────────────────

/** A manual value this old starts to drag on trust (UX §2.3's "check it" prompt is 30 days). */
export const MANUAL_STALE_DAYS = 30;
/** The list stops here. */
export const MAX_HYGIENE = 5;

export interface HygieneItem {
  id: string;
  name: string;
  /** `feed`: the price file is late and fixes itself. `manual`: only the user can fix it. */
  kind: "feed" | "manual";
  days: number;
  value: Paise;
  bps: number;
}

const daysBetween = (from: string, to: string) =>
  Math.max(
    0,
    Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000,
    ),
  );

/**
 * Values old enough to doubt, worst first by `days × share of assets` (§11.8), not by age
 * alone. A priced holding counts only when its file is stale; a manual one from 30 days.
 */
export function hygiene(
  holdings: readonly Holding[],
  today: string,
): { items: HygieneItem[]; more: number } {
  const total = holdings.reduce((t, h) => t + h.value, 0);
  const all: (HygieneItem & { score: number })[] = [];
  for (const h of holdings) {
    if (h.value <= 0) continue;
    const feed = h.price !== undefined;
    if (feed && !h.price?.stale) continue;
    const days = daysBetween(h.price?.asOf ?? h.asOf, today);
    if (!feed && days < MANUAL_STALE_DAYS) continue;
    all.push({
      id: h.id,
      name: h.name,
      kind: feed ? "feed" : "manual",
      days,
      value: h.value,
      bps: shareBps(h.value, total),
      // A rank, not money: a float is fine here.
      score: (days * h.value) / total,
    });
  }
  all.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return {
    items: all.slice(0, MAX_HYGIENE).map(({ score: _, ...item }) => item),
    more: Math.max(0, all.length - MAX_HYGIENE),
  };
}
