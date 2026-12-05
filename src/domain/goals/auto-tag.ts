/**
 * Auto-tag rules (PLAN.md §1.1, ADR-0071 §5, ADR-0075): "all NPS → Retirement". A rule
 * lives on the goal it feeds and only ever proposes tags: the record form pre-fills them,
 * and bulk tagging writes them after the user confirms. A record that already carries a
 * tag is never touched.
 */
import { type Allocation, FULL_BPS } from "../records/common";
import type { AutoTagRule } from "../records/goal";

export interface GoalRule {
  goalId: string;
  /** The goal's priority (1 = most important), which orders overlapping rules. */
  priority: number;
  rule: AutoTagRule;
}

/** What a rule looks at on an asset or liability. */
export interface Taggable {
  kind: string;
  instrument?: { code: string };
}

const norm = (code: string) => code.trim().toUpperCase();

/** A rule matches on the record's kind, or on its instrument code (case-insensitive). */
export function ruleMatches(rule: AutoTagRule, record: Taggable): boolean {
  if (rule.kinds.includes(record.kind)) return true;
  const code = record.instrument?.code;
  return (
    code !== undefined &&
    rule.instrumentCodes.some((c) => norm(c) === norm(code))
  );
}

/** The rules carried by goals, most important first; ties keep the goals' order. */
export function rulesOf(
  goals: readonly {
    id: string;
    data: { priority: number; autoTag?: AutoTagRule };
  }[],
): GoalRule[] {
  return goals
    .flatMap((g) =>
      g.data.autoTag
        ? [{ goalId: g.id, priority: g.data.priority, rule: g.data.autoTag }]
        : [],
    )
    .sort((a, b) => a.priority - b.priority);
}

/**
 * The percent tags every matching rule proposes, in rule order. Together they never pass
 * 100%: a later rule gets what is left, and once nothing is left the rest are skipped.
 */
export function matchRules(
  record: Taggable,
  rules: readonly GoalRule[],
): Allocation[] {
  const out: Allocation[] = [];
  let used = 0;
  for (const r of rules) {
    if (!ruleMatches(r.rule, record)) continue;
    const bps = Math.min(r.rule.bps, FULL_BPS - used);
    if (bps <= 0) break;
    out.push({ goalId: r.goalId, mode: "percent", bps });
    used += bps;
  }
  return out;
}

/**
 * Tags for an untagged record, or `null` when there is nothing to do: the record already
 * carries a tag (rules never rewrite one), or no rule matches it.
 */
export function autoTags(
  record: Taggable & { allocations: readonly Allocation[] },
  rules: readonly GoalRule[],
): Allocation[] | null {
  if (record.allocations.length > 0) return null;
  const tags = matchRules(record, rules);
  return tags.length > 0 ? tags : null;
}
