/**
 * Insights "This year" (UX.md §3.10, §11.1–11.3, ADR-0071 §7, ADR-0077): the trailing twelve
 * months from the daily snapshots plus today's live figure, Household only. Pure; money is
 * integer paise, and each money result is rounded once.
 */
import { contributions, transferIssues } from "../contributions";
import type { Paise } from "../money";
import type { Owner } from "../networth";
import type { Bucket } from "../records/catalogue";
import type { SnapshotData } from "../records/snapshot";
import type { TransactionData } from "../records/transaction";
import { rangeStart } from "../timeline";
import { type BenchmarkSeries, benchmarkReturn } from "./benchmark";
import { cagr, type Flow, xirr, yearsBetween } from "./xirr";

/** Money with a market-like return (§11.2): property, valuables, insurance and lending are out. */
export const PORTFOLIO_BUCKETS: readonly Bucket[] = [
  "cashBank",
  "deposits",
  "investments",
  "retirement",
];
/** Kinds whose return is a rate the government declares (§11.2), listed apart from XIRR. */
export const DECLARED_RATE_KINDS: ReadonlySet<string> = new Set([
  "epf",
  "ppf",
  "nps",
  "sukanyaSamriddhi",
]);
/** The cards need this much history before they say anything (§3.10's empty state). */
export const MIN_HISTORY_MONTHS = 2;
/** ADR-0014: insights deflate at 8%. */
export const INSIGHT_INFLATION_BPS = 800;

export interface LedgerAccount {
  /** Where an asset sits (UX §4.1); a liability has none and is never in a return. */
  bucket?: Bucket;
  owners: readonly Owner[];
}

export type ThisYear =
  | {
      status: "tooEarly";
      /** When the oldest point in the window is old enough, if there is one. */
      readyOn: string | null;
    }
  | {
      status: "ok";
      from: string;
      to: string;
      /** start + contributions + growth = end, to the paisa (§11.1). */
      bridge: {
        start: Paise;
        added: Paise;
        withdrawn: Paise;
        growth: Paise;
        end: Paise;
      };
      /**
       * Money-weighted returns; `null` when they have no answer. `benchmark` is the portfolio's
       * flows put into the index instead (ADR-0080); `null` too without enough index history.
       */
      returns: {
        portfolio: number | null;
        investments: number | null;
        benchmark: number | null;
      };
      /** §11.3: today's figure in the window's opening rupees. */
      real: {
        nominalGain: Paise;
        realGain: Paise;
        inflation: Paise;
        inflationBps: number;
        /** Net worth's CAGR, new savings included. */
        cagr: number | null;
      };
    };

/** `date` moved by `months` (negative goes back), day clamped to the month's end. */
export function shiftMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const at = y * 12 + (m - 1) + months;
  const year = Math.floor(at / 12);
  const month = (at % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(Math.min(d, last))}`;
}

const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

const bucketTotal = (s: SnapshotData, buckets: readonly Bucket[]) =>
  buckets.reduce((t, b) => t + (s.buckets[b] ?? 0), 0);

/**
 * The window's flows into and out of `buckets`, from the investor's side (money in is
 * negative). A transfer inside the set is not a flow; a broken transfer counts nowhere
 * (ADR-0062).
 */
export function bucketFlows(
  legs: readonly TransactionData[],
  accounts: ReadonlyMap<string, LedgerAccount>,
  buckets: readonly Bucket[],
  from: string,
  to: string,
): Flow[] {
  const inSet = (id: string) => {
    const b = accounts.get(id)?.bucket;
    return b !== undefined && buckets.includes(b);
  };
  const broken = new Set(transferIssues(legs).map((i) => i.transferId));
  const flows: Flow[] = [];
  for (const leg of legs) {
    if (leg.date < from || leg.date > to || !inSet(leg.accountId)) continue;
    if (leg.transferId !== undefined) {
      if (broken.has(leg.transferId)) continue;
      const other = legs.find(
        (l) => l !== leg && l.transferId === leg.transferId,
      );
      if (other && inSet(other.accountId)) continue;
    }
    flows.push({
      date: leg.date,
      amount: leg.kind === "in" ? -leg.amount : leg.amount,
    });
  }
  return flows;
}

function returnOf(
  open: SnapshotData,
  close: SnapshotData,
  flows: readonly Flow[],
  buckets: readonly Bucket[],
) {
  return xirr([
    { date: open.date, amount: -bucketTotal(open, buckets) },
    ...flows,
    { date: close.date, amount: bucketTotal(close, buckets) },
  ]);
}

/**
 * The trailing year: opens at the first point on or after a year before `today`, closes at
 * the latest point (today's live figure). Too early until the opening point is
 * `MIN_HISTORY_MONTHS` old.
 */
export function thisYear(input: {
  today: string;
  series: readonly SnapshotData[];
  legs: readonly TransactionData[];
  accounts: ReadonlyMap<string, LedgerAccount>;
  inflationBps?: number;
  /** Index closes for the benchmark, when the device has them. */
  benchmark?: BenchmarkSeries["points"];
}): ThisYear {
  const { today, series, legs, accounts } = input;
  const inflationBps = input.inflationBps ?? INSIGHT_INFLATION_BPS;
  const yearAgo = rangeStart("1Y", today);
  const open = series.find((p) => p.date >= yearAgo && p.date < today);
  const close = series.at(-1);
  if (!open || !close || open.date > shiftMonths(today, -MIN_HISTORY_MONTHS))
    return {
      status: "tooEarly",
      readyOn: open ? shiftMonths(open.date, MIN_HISTORY_MONTHS) : null,
    };

  const from = nextDay(open.date);
  const to = close.date;
  const owners = new Map([...accounts].map(([id, a]) => [id, a.owners]));
  const c = contributions(legs, owners, "household", { from, to });
  const start = open.household.net;
  const end = close.household.net;

  const years = yearsBetween(open.date, to);
  const realEnd = Math.round(end / (1 + inflationBps / 10_000) ** years);
  const nominalGain = end - start;
  const realGain = realEnd - start;

  const flowsOf = (buckets: readonly Bucket[]) =>
    bucketFlows(legs, accounts, buckets, from, to);
  const portfolioFlows = flowsOf(PORTFOLIO_BUCKETS);
  return {
    status: "ok",
    from: open.date,
    to,
    bridge: {
      start,
      added: c.added,
      withdrawn: c.withdrawn,
      growth: end - start - c.net,
      end,
    },
    returns: {
      portfolio: returnOf(open, close, portfolioFlows, PORTFOLIO_BUCKETS),
      investments: returnOf(open, close, flowsOf(["investments"]), [
        "investments",
      ]),
      benchmark: input.benchmark
        ? benchmarkReturn(
            { date: open.date, value: bucketTotal(open, PORTFOLIO_BUCKETS) },
            portfolioFlows,
            to,
            input.benchmark,
          )
        : null,
    },
    real: {
      nominalGain,
      realGain,
      inflation: nominalGain - realGain,
      inflationBps,
      cagr: cagr(start, end, years),
    },
  };
}
