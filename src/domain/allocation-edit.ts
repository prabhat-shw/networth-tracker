/**
 * The allocation editor's maths (UX.md §2.2, #196, ADR-0074). Pure and integer-only: rows
 * are what the user typed, read into `Allocation`s and checked against the record's value
 * with the same `allocatedPaise` the earmark maths uses, so the editor can't save what the
 * schema or the goal totals would later disagree with.
 */
import type { Paise } from "./money";
import { type Allocation, allocatedPaise, FULL_BPS } from "./records/common";

/** One editor row: a percent of the value, or a fixed amount in paise. */
export type AllocationDraft =
  | { goalId: string; mode: "percent"; bps: number | null }
  | { goalId: string; mode: "fixed"; amount: Paise | null };

export type AllocationProblem =
  | "unreadable" // a row's number doesn't parse
  | "overPercent" // percent rows add up to more than 100%
  | "overValue"; // together they claim more than the record is worth

export type DraftResult =
  | { ok: true; allocations: Allocation[] }
  | { ok: false; problem: AllocationProblem };

/**
 * Rows → allocations, or the first reason they can't be saved. A 0% or ₹0 row is dropped
 * (it earmarks nothing), so sliding a goal to zero is the same as untagging it.
 */
export function readDrafts(
  rows: readonly AllocationDraft[],
  value: Paise,
): DraftResult {
  const allocations: Allocation[] = [];
  for (const r of rows) {
    if (r.mode === "percent") {
      if (r.bps === null || r.bps < 0 || r.bps > FULL_BPS)
        return { ok: false, problem: "unreadable" };
      if (r.bps > 0)
        allocations.push({ goalId: r.goalId, mode: "percent", bps: r.bps });
    } else {
      if (r.amount === null || r.amount < 0)
        return { ok: false, problem: "unreadable" };
      if (r.amount > 0)
        allocations.push({ goalId: r.goalId, mode: "fixed", amount: r.amount });
    }
  }
  const percent = allocations.reduce(
    (t, a) => t + (a.mode === "percent" ? a.bps : 0),
    0,
  );
  if (percent > FULL_BPS) return { ok: false, problem: "overPercent" };
  if (allocatedPaise(allocations, Math.max(value, 0)) > Math.max(value, 0))
    return { ok: false, problem: "overValue" };
  return { ok: true, allocations };
}

/** Unallocated left on one record, in paise and in basis points (rounded down). */
export function remainder(
  list: readonly Allocation[],
  value: Paise,
): { paise: Paise; bps: number } {
  if (value <= 0) return { paise: 0, bps: 0 };
  const paise = Math.max(value - allocatedPaise(list, value), 0);
  return { paise, bps: Math.floor((paise * FULL_BPS) / value) };
}

/**
 * Bulk tagging ("tag to…", UX §2.2): hand everything still untagged on a record to one
 * goal. All-percent records stay percent (they follow the value as it moves); once a fixed
 * amount is involved the goal takes the untagged paise as a fixed amount, which is exact.
 * Returns the list unchanged when nothing is left to tag.
 */
export function tagRemainder(
  list: readonly Allocation[],
  value: Paise,
  goalId: string,
): Allocation[] {
  const left = remainder(list, value);
  if (left.paise <= 0) return [...list];
  const allPercent = list.every((a) => a.mode === "percent");
  const existing = list.find((a) => a.goalId === goalId);
  const rest = list.filter((a) => a.goalId !== goalId);
  if (allPercent) {
    const used = list.reduce(
      (t, a) => t + (a.mode === "percent" ? a.bps : 0),
      0,
    );
    const mine = existing?.mode === "percent" ? existing.bps : 0;
    return [...rest, { goalId, mode: "percent", bps: mine + FULL_BPS - used }];
  }
  // Everything the other goals don't claim, so the record ends at exactly zero untagged.
  const amount = value - allocatedPaise(rest, value);
  return [...rest, { goalId, mode: "fixed", amount }];
}
