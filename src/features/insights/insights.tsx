"use client";

import Link from "next/link";
import type { DragHolding } from "@/domain/insights/commission-drag";
import { type Holding, holdingOf } from "@/domain/insights/shape";
import {
  DECLARED_RATE_KINDS,
  type LedgerAccount,
  type ThisYear,
  thisYear,
} from "@/domain/insights/this-year";
import { formatINR, type Paise } from "@/domain/money";
import { ASSET_PLACEMENT } from "@/domain/records/catalogue";
import { istDate } from "@/domain/records/snapshot";
import { useNetWorth } from "@/features/home/net-worth";
import { useUniverses } from "@/features/sync/sync-provider";
import { useValuations } from "@/features/sync/typed-records";
import { PostTaxCard } from "@/features/tax/post-tax";
import { useSeries } from "@/features/timeline/timeline";
import { CardIndex } from "./card-index";
import { CommissionDrag, useAmfiBaseline } from "./commission-drag";
import { Liquidity } from "./liquidity";
import { NomineeGaps } from "./nominee-gaps";
import {
  Card,
  CardBoundary,
  Concentration,
  Hygiene,
  MonthChanges,
} from "./snapshot-cards";
import { type BenchmarkState, useBenchmark } from "./use-benchmark";

const pct = (r: number) =>
  `${r < 0 ? "−" : ""}${Math.abs(r * 100).toFixed(1)}%`;
const signed = (p: Paise) => `${p < 0 ? "−" : "+"}${formatINR(Math.abs(p))}`;
const longDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

function ComeBack({ readyOn }: { readyOn: string | null }) {
  return (
    <p className="text-sm text-neutral-500">
      Come back once you've had a few check-ins. This needs two months of daily
      history
      {readyOn ? `, which you'll have from ${longDate(readyOn)}` : ""}.
    </p>
  );
}

/**
 * Insights, "This year" (UX.md §3.10, #199, ADR-0077): contribution vs growth, money-weighted
 * returns beside declared rates, and nominal vs real; then the snapshot cards (#200,
 * ADR-0078). Household figures; computed on the device from snapshots and transactions.
 */
export function Insights() {
  const { series, typed } = useSeries();
  const valuations = useValuations();
  const bench = useBenchmark();
  const amfiBaseline = useAmfiBaseline();
  const amfiToday = useUniverses().amfi;
  const worth = useNetWorth();
  const accounts = new Map<string, LedgerAccount>();
  const declared: { id: string; name: string; value: Paise }[] = [];
  const holdings: Holding[] = [];
  const funds: DragHolding[] = [];
  for (const e of typed.asset) {
    if (e.result.status !== "ok") continue;
    const a = e.result.value;
    if (a.kind === "mutualFund") funds.push({ id: e.id, data: a });
    const v = valuations.get(e.id);
    const held = v && holdingOf(e.id, a, v);
    if (held) holdings.push(held);
    accounts.set(e.id, {
      bucket: ASSET_PLACEMENT[a.kind].bucket,
      owners: a.owners,
    });
    if (a.includeInNetWorth && DECLARED_RATE_KINDS.has(a.kind))
      declared.push({
        id: e.id,
        name: a.name,
        value: valuations.get(e.id)?.value ?? a.value,
      });
  }
  for (const e of typed.liability)
    if (e.result.status === "ok")
      accounts.set(e.id, { owners: e.result.value.owners });
  const legs = typed.transaction.flatMap((e) =>
    e.result.status === "ok" ? [e.result.value] : [],
  );
  const today = istDate(new Date());
  const year = thisYear({
    today,
    series,
    legs,
    accounts,
    ...(bench.status === "ok" ? { benchmark: bench.points } : {}),
  });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-neutral-500">
        {year.status === "ok"
          ? `Household, ${longDate(year.from)} to ${longDate(year.to)}.`
          : "Household figures."}{" "}
        Worked out on this device from your daily check-ins and transactions.
      </p>
      <CardIndex />
      <Bridge year={year} />
      <Returns year={year} declared={declared} bench={bench} />
      <Real year={year} />
      <CardBoundary title="What changed this month">
        <MonthChanges series={series} today={today} />
      </CardBoundary>
      <CardBoundary title="Data hygiene">
        <Hygiene holdings={holdings} today={today} />
      </CardBoundary>
      <CardBoundary title="Nominees">
        <NomineeGaps holdings={holdings} />
      </CardBoundary>
      <CardBoundary title="Concentration">
        <Concentration holdings={holdings} />
      </CardBoundary>
      <CardBoundary title="Liquidity ladder">
        <Liquidity holdings={holdings} />
      </CardBoundary>
      <CardBoundary title="Regular vs direct">
        <Card title="Regular vs direct">
          <CommissionDrag
            holdings={funds}
            today={amfiToday}
            baseline={amfiBaseline}
          />
        </Card>
      </CardBoundary>
      <CardBoundary title="After tax">
        <Card title="After tax">
          <PostTaxCard
            estimate={worth.tax ?? null}
            net={worth.lenses.household.net}
          />
        </Card>
      </CardBoundary>
    </div>
  );
}

function Bridge({ year }: { year: ThisYear }) {
  return (
    <Card title="Contribution vs growth">
      {year.status !== "ok" ? (
        <ComeBack readyOn={year.readyOn} />
      ) : (
        <>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
            <dt>On {longDate(year.from)}</dt>
            <dd className="text-right">{formatINR(year.bridge.start)}</dd>
            <dt>You added</dt>
            <dd className="text-right">{signed(year.bridge.added)}</dd>
            {year.bridge.withdrawn > 0 && (
              <>
                <dt>You took out</dt>
                <dd className="text-right">{signed(-year.bridge.withdrawn)}</dd>
              </>
            )}
            <dt>Markets, interest and revaluation</dt>
            <dd className="text-right">{signed(year.bridge.growth)}</dd>
            <dt className="font-semibold">Today</dt>
            <dd className="text-right font-semibold">
              {formatINR(year.bridge.end)}
            </dd>
          </dl>
          <p className="text-xs text-neutral-500">
            "Added" counts the money in and out you've recorded on accounts.
            Transfers between your own accounts aren't new money.
          </p>
          <Link href="/networth" className="text-xs underline">
            See it on the timeline
          </Link>
        </>
      )}
    </Card>
  );
}

function Returns({
  year,
  declared,
  bench,
}: {
  year: ThisYear;
  declared: readonly { id: string; name: string; value: Paise }[];
  bench: BenchmarkState;
}) {
  const row = (label: string, r: number | null) => (
    <li className="flex justify-between gap-4">
      <span>{label}</span>
      <span className="tabular-nums font-medium">
        {r === null ? "Not enough to work out" : `${pct(r)} a year`}
      </span>
    </li>
  );
  return (
    <Card title="Money-weighted return (XIRR)">
      {year.status !== "ok" ? (
        <ComeBack readyOn={year.readyOn} />
      ) : (
        <>
          <ul className="flex flex-col gap-1 text-sm">
            {row("Portfolio", year.returns.portfolio)}
            {row("Investments", year.returns.investments)}
          </ul>
          <section
            aria-label="Benchmark"
            className="flex flex-col gap-1 border-t border-neutral-200 pt-2 text-sm dark:border-neutral-800"
          >
            <p className="flex justify-between gap-4">
              <span>Same money in the Nifty 50</span>
              <span className="tabular-nums font-medium">
                {bench.status === "loading"
                  ? "Loading…"
                  : bench.status === "unavailable"
                    ? "Couldn't load the index"
                    : year.returns.benchmark === null
                      ? "Index history doesn't reach back yet"
                      : `${pct(year.returns.benchmark)} a year`}
              </span>
            </p>
            <p className="text-xs text-neutral-500">
              Your portfolio's opening value and every amount you added or took
              out, put into the Nifty 50 on the same dates. This is the price
              index, which excludes dividends (about 1.3% a year), so it
              understates what an index fund earned.
            </p>
          </section>
          <p className="text-xs text-neutral-500">
            Portfolio is cash, deposits, investments and retirement. Property,
            gold, valuables and money lent are left out: their values aren't
            priced often enough for a return to mean much.
          </p>
          <Link href="/accounts" className="text-xs underline">
            Check the money in and out on Accounts
          </Link>
        </>
      )}
      {declared.length > 0 && (
        <section aria-label="Declared-rate accounts">
          <h3 className="text-sm font-medium">Declared rate, not XIRR</h3>
          <ul className="flex flex-col gap-1 text-sm text-neutral-500 italic">
            {declared.map((d) => (
              <li key={d.id} className="flex justify-between gap-4">
                <span>{d.name}</span>
                <span className="tabular-nums">{formatINR(d.value)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-neutral-500">
            EPF, PPF, NPS and Sukanya Samriddhi earn a rate the government
            declares (NPS follows its fund). A solved return here would claim
            more precision than these accounts have.
          </p>
        </section>
      )}
    </Card>
  );
}

function Real({ year }: { year: ThisYear }) {
  return (
    <Card title="Nominal vs real">
      {year.status !== "ok" ? (
        <ComeBack readyOn={year.readyOn} />
      ) : (
        <>
          <p className="text-sm">
            {year.real.nominalGain > 0
              ? `Of the ${formatINR(year.real.nominalGain)} gain, ${formatINR(Math.max(year.real.realGain, 0))} was real. ${formatINR(Math.min(year.real.inflation, year.real.nominalGain))} reflects ${year.real.inflationBps / 100}% inflation, not new wealth.`
              : `Net worth moved ${signed(year.real.nominalGain)}. After ${year.real.inflationBps / 100}% inflation, that's ${signed(year.real.realGain)} in real terms.`}
          </p>
          {year.real.cagr !== null && (
            <p className="text-sm">
              Net worth grew {pct(year.real.cagr)} a year, new savings included.
            </p>
          )}
          <Link href="/networth" className="text-xs underline">
            See it on the timeline
          </Link>
        </>
      )}
    </Card>
  );
}
