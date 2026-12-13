/**
 * Vehicle depreciation (#300, ADR-0113 §9, ADR-0118). Pure and integer-only: a value falls
 * from the record's own `value` at its `asOf` on a yearly curve. Time runs in months on the
 * `asOf` anniversaries (a month is `d / D` of its own days), so a full year is exact.
 *
 * - `straightLine`: `rateBps` of the base a year, linearly, stopping at ₹0.
 * - `declining`: `rateBps` of the year's opening value a year, compounding on each `asOf`
 *   anniversary and falling linearly within the year, so it never reaches ₹0 below 100%.
 */
import type { Paise } from "../money";
import { monthPosition } from "./calendar";
import { roundDiv } from "./growth";

export const DEPRECIATION_METHODS = ["declining", "straightLine"] as const;
export type DepreciationMethod = (typeof DEPRECIATION_METHODS)[number];

export interface Depreciation {
  method: DepreciationMethod;
  /** A yearly rate in basis points (15% = 1500). */
  rateBps: number;
}

/** The curve the add form pre-fills (ADR-0113 §9): declining balance at 15% a year. */
export const DEFAULT_DEPRECIATION: Depreciation = {
  method: "declining",
  rateBps: 1500,
};

const ZERO = BigInt(0);
const FULL = BigInt(10_000);
const YEAR = BigInt(12);

/** `base` paise at `from`, depreciated on `curve` to `to` (the base itself when `to` ≤ `from`). */
export function depreciate(
  base: Paise,
  from: string,
  to: string,
  curve: Depreciation,
): Paise {
  if (to <= from || base <= 0) return base;
  const { k, d, D } = monthPosition(from, to);
  const rate = BigInt(curve.rateBps);
  const v = BigInt(base);
  if (curve.method === "straightLine") {
    // v × (1 − r × (k + d/D) / 12), over 10 000 × 12 × D.
    const left = FULL * YEAR * BigInt(D) - rate * BigInt(k * D + d);
    if (left <= ZERO) return 0;
    return Number(roundDiv(v * left, FULL * YEAR * BigInt(D)));
  }
  // v × (1 − r)^years × (1 − r × (months into the year + d/D) / 12).
  const years = Math.floor(k / 12);
  const within = FULL * YEAR * BigInt(D) - rate * BigInt((k % 12) * D + d);
  const kept = (FULL - rate) ** BigInt(years);
  return Number(
    roundDiv(
      v * kept * within,
      FULL ** BigInt(years) * FULL * YEAR * BigInt(D),
    ),
  );
}
