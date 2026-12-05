"use client";

import Link from "next/link";
import { Component, type ReactNode } from "react";
import { hygiene, monthChange } from "@/domain/insights/changes";
import {
  concentration,
  type Holding,
  liquidityLadder,
  type Tier,
} from "@/domain/insights/shape";
import { formatINR, type Paise } from "@/domain/money";
import type { SnapshotData } from "@/domain/records/snapshot";
import { BUCKET_LABEL } from "@/features/add/kinds";

export const cardClass =
  "flex flex-col gap-2 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800";

const pctOf = (bps: number) => `${(bps / 100).toFixed(bps < 1_000 ? 1 : 0)}%`;
const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export function Card({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={cardClass}>
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** One card's failure stays on that card: an inline alert, never a blank screen (UX §3.10). */
export class CardBoundary extends Component<
  { title: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Card title={this.props.title}>
        <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
          This card couldn't be worked out. The rest of Insights is unaffected.
        </p>
      </Card>
    );
  }
}

const TIER_LABEL: Readonly<Record<Tier, string>> = {
  today: "Reachable today",
  month: "Within a month",
  year: "Within a year",
  locked: "Locked until retirement or maturity",
  illiquid: "Illiquid",
};
const TIER_CLASS: Readonly<Record<Tier, string>> = {
  today: "bg-emerald-600",
  month: "bg-emerald-500",
  year: "bg-emerald-400",
  locked: "bg-emerald-300",
  illiquid: "bg-neutral-300 dark:bg-neutral-600",
};

export function Liquidity({ holdings }: { holdings: readonly Holding[] }) {
  const l = liquidityLadder(holdings);
  const quick = l.tiers.filter((t) => t.tier === "today" || t.tier === "month");
  const quickAmount = quick.reduce((s, t) => s + t.amount, 0);
  const quickTagged = quick.reduce((s, t) => s + t.earmarked, 0);
  return (
    <Card title="Liquidity ladder">
      {l.total === 0 ? (
        <p className="text-sm text-neutral-500">Add an account to see this.</p>
      ) : (
        <>
          <div className="flex h-3 overflow-hidden rounded-full" aria-hidden>
            {l.tiers.map((t) => (
              <div
                key={t.tier}
                className={TIER_CLASS[t.tier]}
                style={{ width: `${(t.amount / l.total) * 100}%` }}
              />
            ))}
          </div>
          <ul className="flex flex-col gap-1 text-sm">
            {l.tiers.map((t) => (
              <li key={t.tier} className="flex justify-between gap-4">
                <span className="flex items-center gap-2">
                  <span
                    className={`size-2 rounded-full ${TIER_CLASS[t.tier]}`}
                  />
                  {TIER_LABEL[t.tier]}
                </span>
                <span className="tabular-nums">{formatINR(t.amount)}</span>
              </li>
            ))}
          </ul>
          {quickTagged > 0 && (
            <p className="text-xs text-neutral-500">
              {formatINR(quickTagged)} of the {formatINR(quickAmount)} you can
              reach within a month is earmarked for goals.
            </p>
          )}
          {(l.goldHaircut || l.breakPenalty) && (
            <p className="text-xs text-neutral-500">
              {l.goldHaircut &&
                "Gold is shown at its price; selling it costs a discount. "}
              {l.breakPenalty && "A deposit broken early pays a penalty."}
            </p>
          )}
        </>
      )}
    </Card>
  );
}

export function Concentration({ holdings }: { holdings: readonly Holding[] }) {
  const c = concentration(holdings);
  const top = c.institutions[0]?.amount ?? 0;
  return (
    <Card title="Concentration">
      {c.total === 0 ? (
        <p className="text-sm text-neutral-500">Add an account to see this.</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-neutral-500">Employer</dt>
              <dd className="font-medium">
                {c.employer
                  ? `${c.employer.name}: ${pctOf(c.employer.bps)}`
                  : "None set"}
              </dd>
            </div>
            <div>
              <dt className="text-neutral-500">Largest single stock</dt>
              <dd className="font-medium">
                {c.stock ? `${c.stock.name}: ${pctOf(c.stock.bps)}` : "None"}
              </dd>
            </div>
          </dl>
          {c.employer && c.employer.kinds.length > 1 && (
            <p className="text-sm">
              {c.employer.name} backs {c.employer.kinds.length} of your holdings
              and pays your salary: that's several bets on one company, not one.
            </p>
          )}
          {c.institutions.length > 0 && (
            <ul
              aria-label="By institution"
              className="flex flex-col gap-1 text-sm"
            >
              {c.institutions.map((i) => (
                <li key={i.name} className="flex flex-col gap-0.5">
                  <span className="flex justify-between gap-4">
                    <span>{i.name}</span>
                    <span className="tabular-nums">
                      {formatINR(i.amount)} · {pctOf(i.bps)}
                    </span>
                  </span>
                  <span
                    aria-hidden
                    className="h-1.5 rounded-full bg-sky-600"
                    style={{ width: `${(i.amount / top) * 100}%` }}
                  />
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-neutral-500">
            Percentages are of total assets.
            {c.unnamed > 0 &&
              ` ${formatINR(c.unnamed)} has no institution set and isn't ranked.`}{" "}
            Put the employer's name as the institution on EPF and RSUs to see
            employer exposure.
          </p>
        </>
      )}
    </Card>
  );
}

const signed = (p: Paise) => `${p < 0 ? "−" : "+"}${formatINR(Math.abs(p))}`;

export function MonthChanges({
  series,
  today,
}: {
  series: readonly SnapshotData[];
  today: string;
}) {
  const c = monthChange(series, today);
  return (
    <Card title="What changed this month">
      {c.status !== "ok" ? (
        <p className="text-sm text-neutral-500">
          Come back once you've had a few check-ins. This needs a month of daily
          history
          {c.readyOn ? `, which you'll have from ${shortDate(c.readyOn)}` : ""}.
        </p>
      ) : (
        <>
          <p className="text-sm">
            Since {shortDate(c.since)}, net worth moved{" "}
            <span className="font-medium tabular-nums">{signed(c.net)}</span>.
          </p>
          {c.lines.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm">
              {c.lines.map((l) => (
                <li key={l.line} className="flex justify-between gap-4">
                  <span>
                    {l.line === "liabilities"
                      ? "Loans and cards"
                      : BUCKET_LABEL[l.line]}
                  </span>
                  <span
                    className={`tabular-nums ${l.amount < 0 ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}
                  >
                    {l.amount < 0 ? "▼" : "▲"} {signed(l.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-neutral-500">
            Daily check-ins keep totals by category, so this is by category, not
            by account. Loans and cards show their effect on net worth.
          </p>
        </>
      )}
    </Card>
  );
}

export function Hygiene({
  holdings,
  today,
}: {
  holdings: readonly Holding[];
  today: string;
}) {
  const { items, more } = hygiene(holdings, today);
  return (
    <Card title="Data hygiene">
      {items.length === 0 ? (
        <p className="text-sm text-neutral-500">
          Every value is recent. Nothing to check.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-2 text-sm">
            {items.map((i) => (
              <li key={i.id} className="flex flex-col">
                <span className="flex justify-between gap-4">
                  <span className="font-medium">{i.name}</span>
                  <span className="tabular-nums">{pctOf(i.bps)} of assets</span>
                </span>
                <span className="text-xs text-neutral-500">
                  {i.kind === "manual"
                    ? `You set this ${i.days} days ago. Only you can update it.`
                    : `Price is ${i.days} days old. It updates by itself when the feed catches up.`}
                </span>
              </li>
            ))}
          </ul>
          {more > 0 && (
            <p className="text-xs text-neutral-500">And {more} more.</p>
          )}
          <Link href="/accounts" className="text-xs underline">
            Update on Accounts
          </Link>
        </>
      )}
    </Card>
  );
}
