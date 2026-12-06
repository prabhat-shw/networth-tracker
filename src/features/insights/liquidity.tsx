"use client";

import Link from "next/link";
import {
  type Holding,
  liquidityLadder,
  type Tier,
} from "@/domain/insights/shape";
import { formatINR } from "@/domain/money";
import { Card } from "./snapshot-cards";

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
          {quickTagged > 0 && (
            <Link href="/goals" className="text-xs underline">
              See what it's earmarked for
            </Link>
          )}
        </>
      )}
    </Card>
  );
}
