"use client";

import { useMemo } from "react";
import { claims, type EarmarkSource, earmarks } from "@/domain/earmarks";
import {
  type GoalError,
  type GoalProjection,
  type GoalStatus,
  projectGoal,
} from "@/domain/goals/projection";
import type { Paise } from "@/domain/money";
import { netWorthValue } from "@/domain/networth";
import {
  owedItems,
  priceSummary,
  type Valuation,
} from "@/domain/prices/valuation";
import type { AssetData } from "@/domain/records/asset";
import {
  ASSET_PLACEMENT,
  type Bucket,
  LIABILITY_PLACEMENT,
} from "@/domain/records/catalogue";
import type { GoalData } from "@/domain/records/goal";
import type { LiabilityData } from "@/domain/records/liability";
import { istDate } from "@/domain/records/snapshot";
import type { Entry } from "@/domain/records/typed";
import { useLens } from "@/features/lens/lens-bar";
import {
  useAssets,
  useGoals,
  useLiabilities,
  useValuations,
} from "@/features/sync/typed-records";

/**
 * Readable records as earmark sources, priced holdings at their market value. A won chit's
 * remaining instalments (#315, ADR-0121) join as an unearmarked liability, as on Home.
 */
export function sources(
  side: EarmarkSource["side"],
  list: readonly Entry<AssetData | LiabilityData>[],
  valuations: ReadonlyMap<string, Valuation> = new Map(),
): EarmarkSource[] {
  return list.flatMap((e) => {
    if (e.result.status !== "ok") return [];
    const data = e.result.value;
    const v = valuations.get(e.id);
    const owed = side === "asset" && v ? owedItems(data as AssetData, v) : [];
    return [
      {
        side,
        value: v?.value ?? netWorthValue(data),
        includeInNetWorth: data.includeInNetWorth,
        allocations: data.allocations,
        owners: data.owners,
      },
      ...owed.map((o) => ({ ...o, allocations: [] })),
    ];
  });
}

/** One record's earmark to a goal: an asset funds it, a liability (a home loan) offsets it. */
export interface Funding {
  recordId: string;
  name: string;
  side: "asset" | "liability";
  bucket: Bucket;
  /** Household claim, ≥ 0; a liability's claim counts against the goal. */
  claim: Paise;
  asset?: AssetData;
}

export interface GoalView {
  id: string;
  data: GoalData;
  /** Earmarked in the device's lens (ADR-0055): what the card's amount line shows. */
  earmarked: Paise;
  /** The goal's own projection, from Household earmarks and its SIP (ADR-0073 §1). */
  projection: GoalProjection | GoalError;
  funding: Funding[];
}

/**
 * Every readable goal with its earmarks, projection and funding, plus Unallocated in the
 * lens. Shared by the Goals list, goal detail and Home's nudges (#195).
 */
export function useGoalBook() {
  const goals = useGoals();
  const assets = useAssets();
  const liabilities = useLiabilities();
  const valuations = useValuations();
  const { lens } = useLens();
  const today = istDate(new Date());
  return useMemo(() => {
    const readable: { id: string; data: GoalData }[] = [];
    let unreadable = 0;
    for (const g of goals)
      if (g.result.status === "ok")
        readable.push({ id: g.id, data: g.result.value });
      else unreadable++;
    readable.sort(
      (a, b) =>
        a.data.priority - b.data.priority ||
        a.data.targetDate.localeCompare(b.data.targetDate),
    );
    const ids = new Set(readable.map((g) => g.id));
    const all = [
      ...sources("asset", assets, valuations),
      ...sources("liability", liabilities),
    ];
    const inLens = earmarks(all, ids, lens);
    const whole = earmarks(all, ids, "household");

    const funding = new Map<string, Funding[]>();
    const fund = (
      side: Funding["side"],
      e: Entry<AssetData | LiabilityData>,
    ) => {
      if (e.result.status !== "ok" || !e.result.value.includeInNetWorth) return;
      const data = e.result.value;
      const value = valuations.get(e.id)?.value ?? netWorthValue(data);
      const bucket =
        side === "asset"
          ? ASSET_PLACEMENT[(data as AssetData).kind].bucket
          : LIABILITY_PLACEMENT[(data as LiabilityData).kind].bucket;
      for (const [goalId, claim] of claims(data.allocations, value)) {
        if (!ids.has(goalId)) continue;
        const list = funding.get(goalId) ?? [];
        list.push({
          recordId: e.id,
          name: data.name,
          side,
          bucket,
          claim,
          ...(side === "asset" ? { asset: data as AssetData } : {}),
        });
        funding.set(goalId, list);
      }
    };
    for (const e of assets) fund("asset", e);
    for (const e of liabilities) fund("liability", e);

    const views: GoalView[] = readable.map(({ id, data }) => ({
      id,
      data,
      earmarked: inLens.byGoal.get(id) ?? 0,
      projection: projectGoal(
        {
          ...data,
          earmarked: whole.byGoal.get(id) ?? 0,
          monthlyContribution: data.monthlyContribution ?? 0,
        },
        today,
      ),
      funding: (funding.get(id) ?? []).sort((a, b) => b.claim - a.claim),
    }));
    return {
      goals: views,
      unreadable,
      unallocated: inLens.unallocated,
      earmarked: [...inLens.byGoal.values()].reduce((t, p) => t + p, 0),
      hasNetWorth: all.some((s) => s.includeInNetWorth),
      prices: priceSummary([...valuations.values()]),
      today,
    };
  }, [goals, assets, liabilities, valuations, lens, today]);
}

const STATUS: Record<GoalStatus, { icon: string; word: string; tone: string }> =
  {
    onTrack: {
      icon: "✓",
      word: "On track",
      tone: "text-emerald-700 dark:text-emerald-400",
    },
    atRisk: {
      icon: "⚠",
      word: "At risk",
      tone: "text-amber-700 dark:text-amber-300",
    },
    offTrack: {
      icon: "✕",
      word: "Off track",
      tone: "text-red-700 dark:text-red-400",
    },
  };

/** Icon and word, always (UX.md §3.6); the colour only reinforces. */
export function StatusBadge({ status }: { status: GoalStatus }) {
  const s = STATUS[status];
  return (
    <span className={`text-xs font-medium ${s.tone}`}>
      <span aria-hidden>{s.icon} </span>
      {s.word}
    </span>
  );
}

/** Progress toward the inflated target, as a bar plus the percentage in text. */
export function Meter({ bps }: { bps: number }) {
  const pct = Math.floor(bps / 100);
  return (
    <div className="flex items-center gap-2">
      <div
        role="progressbar"
        aria-label="Progress to target"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${pct}%`, background: "var(--chart-1)" }}
        />
      </div>
      <span className="text-xs tabular-nums">{pct}%</span>
    </div>
  );
}

/** The Alert a goal shows instead of numbers it can't compute (UX.md §3.7). */
export function ProjectionAlert({ error }: { error: GoalError }) {
  return (
    <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
      ⚠{" "}
      {error === "targetPassed" &&
        "The target date has passed, so there's nothing to project. Edit the goal to set a new date."}
    </p>
  );
}
