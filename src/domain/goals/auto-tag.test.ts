import { describe, expect, it } from "vitest";
import { FULL_BPS } from "../records/common";
import type { AutoTagRule } from "../records/goal";
import {
  autoTags,
  type GoalRule,
  matchRules,
  ruleMatches,
  rulesOf,
} from "./auto-tag";

const rule = (r: Partial<AutoTagRule>): AutoTagRule => ({
  kinds: [],
  instrumentCodes: [],
  bps: FULL_BPS,
  ...r,
});
const goal = (id: string, priority: number, autoTag?: AutoTagRule) => ({
  id,
  data: { priority, autoTag },
});

const nps = { kind: "nps" };
const fund = { kind: "mutualFund", instrument: { code: "120503" } };
const stock = { kind: "stock", instrument: { code: "infy" } };

describe("ruleMatches", () => {
  it("matches on kind or instrument code, ignoring the code's case", () => {
    expect(ruleMatches(rule({ kinds: ["nps", "epf"] }), nps)).toBe(true);
    expect(ruleMatches(rule({ instrumentCodes: ["120503"] }), fund)).toBe(true);
    expect(ruleMatches(rule({ instrumentCodes: [" INFY"] }), stock)).toBe(true);
    expect(ruleMatches(rule({ kinds: ["epf"] }), nps)).toBe(false);
    expect(ruleMatches(rule({ instrumentCodes: ["120503"] }), nps)).toBe(false);
  });
});

describe("rulesOf", () => {
  it("keeps goals with a rule, most important first, ties in list order", () => {
    const rules = rulesOf([
      goal("travel", 3, rule({ kinds: ["cash"] })),
      goal("house", 2),
      goal("college", 1, rule({ kinds: ["ppf"] })),
      goal("car", 3, rule({ kinds: ["wallet"] })),
    ]);
    expect(rules.map((r) => r.goalId)).toEqual(["college", "travel", "car"]);
  });
});

describe("matchRules", () => {
  const rules: GoalRule[] = rulesOf([
    goal("retire", 1, rule({ kinds: ["nps"], bps: 6000 })),
    goal("college", 2, rule({ kinds: ["nps", "mutualFund"], bps: 6000 })),
    goal("house", 3, rule({ kinds: ["nps"] })),
  ]);

  it("tags every matching goal and never passes 100%", () => {
    expect(matchRules(nps, rules)).toEqual([
      { goalId: "retire", mode: "percent", bps: 6000 },
      { goalId: "college", mode: "percent", bps: 4000 },
    ]);
    expect(matchRules(fund, rules)).toEqual([
      { goalId: "college", mode: "percent", bps: 6000 },
    ]);
  });

  it("proposes nothing when no rule matches", () => {
    expect(matchRules(stock, rules)).toEqual([]);
    expect(matchRules(nps, [])).toEqual([]);
  });
});

describe("autoTags", () => {
  const rules = rulesOf([goal("retire", 1, rule({ kinds: ["nps"] }))]);

  it("tags an untagged record", () => {
    expect(autoTags({ ...nps, allocations: [] }, rules)).toEqual([
      { goalId: "retire", mode: "percent", bps: FULL_BPS },
    ]);
  });

  it("never rewrites a tagged record, even a partly tagged one", () => {
    const tagged = {
      ...nps,
      allocations: [{ goalId: "house", mode: "fixed" as const, amount: 1 }],
    };
    expect(autoTags(tagged, rules)).toBeNull();
  });

  it("returns null when nothing matches", () => {
    expect(autoTags({ ...stock, allocations: [] }, rules)).toBeNull();
  });
});
