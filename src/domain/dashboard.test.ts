import { describe, expect, it } from "vitest";
import {
  composition,
  MAX_NUDGES,
  type NudgeGoal,
  nudges,
  trend,
} from "./dashboard";
import type { GoalProjection } from "./goals/projection";
import type { SnapshotData } from "./records/snapshot";

const A = "0a000000-0000-4000-8000-0000000000a1";
const B = "0a000000-0000-4000-8000-0000000000b2";
const t = (net: number) => ({ assets: Math.max(net, 0), liabilities: 0, net });
const snap = (date: string, a: number, b: number): SnapshotData => ({
  date,
  household: t(a + b),
  members: { [A]: t(a), [B]: t(b) },
  formerMembers: t(0),
  buckets: {},
  stale: false,
});

const TODAY = "2026-12-05";

describe("trend", () => {
  it("has no delta with fewer than two points", () => {
    expect(trend([], "household", TODAY)).toEqual({ points: [] });
    const one = trend([snap(TODAY, 10, 5)], "household", TODAY);
    expect(one.delta).toBeUndefined();
    expect(one.points).toEqual([{ date: TODAY, net: 15 }]);
  });

  it("measures the month from the last point on or before a month ago", () => {
    const series = [
      snap("2026-10-01", 1, 0),
      snap("2026-11-05", 10, 0),
      snap("2026-11-20", 20, 0),
      snap(TODAY, 35, 5),
    ];
    expect(trend(series, "household", TODAY).delta).toEqual({
      amount: 30,
      since: "2026-11-05",
      month: true,
    });
    expect(trend(series, B, TODAY).delta?.amount).toBe(5);
  });

  it("says since when when history is younger than a month", () => {
    const series = [snap("2026-11-20", 20, 0), snap(TODAY, 15, 0)];
    expect(trend(series, A, TODAY).delta).toEqual({
      amount: -5,
      since: "2026-11-20",
      month: false,
    });
  });

  it("keeps twelve months of points but measures across the gap", () => {
    const series = [snap("2025-06-01", 1, 0), snap(TODAY, 2, 0)];
    const r = trend(series, "household", TODAY);
    expect(r.points.map((p) => p.date)).toEqual([TODAY]);
    expect(r.delta).toEqual({ amount: 1, since: "2025-06-01", month: true });
  });
});

describe("composition", () => {
  const joint = [
    { memberId: A, shareBps: 5000 },
    { memberId: B, shareBps: 5000 },
  ];
  const assets = [
    {
      bucket: "investments" as const,
      value: 101,
      includeInNetWorth: true,
      owners: joint,
    },
    {
      bucket: "cashBank" as const,
      value: 40,
      includeInNetWorth: true,
      owners: [{ memberId: A, shareBps: 10_000 }],
    },
    {
      bucket: "property" as const,
      value: 999,
      includeInNetWorth: false,
      owners: joint,
    },
  ];

  it("sums by bucket in catalogue order and drops empty buckets", () => {
    expect(composition(assets, "household")).toEqual([
      { bucket: "cashBank", amount: 40 },
      { bucket: "investments", amount: 101 },
    ]);
  });

  it("splits by ownership share under a member's lens", () => {
    expect(composition(assets, { memberId: B })).toEqual([
      { bucket: "investments", amount: 50 },
    ]);
  });
});

describe("nudges", () => {
  const p = (status: GoalProjection["status"]): GoalProjection => ({
    months: 12,
    inflatedTarget: 100,
    progressBps: 0,
    shortfall: 100,
    projected: 0,
    requiredMonthlySip: 9,
    status,
  });
  const goal = (
    id: string,
    priority: number,
    projection: NudgeGoal["projection"],
  ): NudgeGoal => ({ id, name: id, priority, projection });
  const calm = { asOf: "2026-12-04", stale: false };

  it("is empty for a calm month", () => {
    expect(
      nudges({
        unallocated: 0,
        goals: [goal("g", 1, p("onTrack"))],
        prices: calm,
      }),
    ).toEqual([]);
  });

  it("ranks unallocated, then goals by priority and severity, then stale prices", () => {
    const out = nudges({
      unallocated: 500,
      goals: [
        goal("later", 3, p("atRisk")),
        goal("risk", 1, p("atRisk")),
        goal("passed", 1, "targetPassed"),
      ],
      prices: { asOf: "2026-12-01", stale: true },
    });
    expect(out).toEqual([
      { kind: "unallocated", amount: 500 },
      {
        kind: "goal",
        goalId: "passed",
        name: "passed",
        status: "targetPassed",
      },
      {
        kind: "goal",
        goalId: "risk",
        name: "risk",
        status: "atRisk",
        requiredMonthlySip: 9,
      },
    ]);
    expect(out).toHaveLength(MAX_NUDGES);
  });

  it("shows stale prices when nothing outranks them, never negative Unallocated", () => {
    expect(
      nudges({
        unallocated: -10,
        goals: [],
        prices: { asOf: "2026-12-01", stale: true },
      }),
    ).toEqual([{ kind: "stale", asOf: "2026-12-01" }]);
  });
});
