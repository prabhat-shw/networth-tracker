/**
 * Capital-gains rules as data, keyed by Indian financial year (#28, ADR-0082). The maths in
 * `capital-gains.ts` reads only this table: a budget that changes a rate is a new row here,
 * never an edit to logic. Rates are integer basis points; amounts are integer paise.
 */
import type { Paise } from "../money";

/**
 * How a holding is taxed. `equity`: listed shares and equity-oriented funds (STT paid).
 * `debt`: debt funds, at slab rate when bought from `specifiedFrom` on. `other`: foreign
 * shares, RSUs, gold and international funds. `vda`: crypto and other virtual digital assets.
 */
export type TaxClass = "equity" | "debt" | "other" | "vda";

/** A rate in basis points, or the holder's income-tax slab. */
export type Rate = number | "slab";

export interface ClassRule {
  /** Long-term once held for more than this many months; `null`: no long term (VDA). */
  longAfterMonths: number | null;
  longRate: Rate;
  shortRate: Rate;
  /** Long-term gains exempt per person per year (equity only). */
  exemption: Paise;
  /** Losses can't be set off, even against another holding of the class (VDA). */
  noSetOff?: boolean;
}

export interface FyRules {
  /** `2024-25`: 1 Apr 2024 to 31 Mar 2025. */
  fy: string;
  /** Health and education cess on the tax. */
  cessBps: number;
  /** Lots of debt funds bought on or after this date are taxed at slab, however long held. */
  specifiedFrom: string;
  classes: Record<TaxClass, ClassRule>;
}

/** The slab the estimate assumes when the household hasn't said: the top one. */
export const DEFAULT_SLAB_BPS = 3_000;

/**
 * From 23 Jul 2024 (Finance (No. 2) Act 2024): equity LTCG 12.5% over ₹1.25 lakh, STCG 20%;
 * indexation gone; other assets long-term after 24 months at 12.5%. FY24-25 uses these for
 * the whole year (the estimate is of a sale today). Later years kept them.
 */
const POST_JULY_2024: Omit<FyRules, "fy"> = {
  cessBps: 400,
  specifiedFrom: "2023-04-01",
  classes: {
    equity: {
      longAfterMonths: 12,
      longRate: 1_250,
      shortRate: 2_000,
      exemption: 1_25_000 * 100,
    },
    debt: {
      longAfterMonths: 24,
      longRate: 1_250,
      shortRate: "slab",
      exemption: 0,
    },
    other: {
      longAfterMonths: 24,
      longRate: 1_250,
      shortRate: "slab",
      exemption: 0,
    },
    vda: {
      longAfterMonths: null,
      longRate: 3_000,
      shortRate: 3_000,
      exemption: 0,
      noSetOff: true,
    },
  },
};

/** Oldest first. Add a row when a budget changes a rate. */
export const CAPITAL_GAINS: readonly FyRules[] = [
  { fy: "2024-25", ...POST_JULY_2024 },
  { fy: "2025-26", ...POST_JULY_2024 },
  { fy: "2026-27", ...POST_JULY_2024 },
];

/** The financial year a date falls in: `2026-12-06` → `2026-27`, `2027-02-01` → `2026-27`. */
export function fyOf(date: string): string {
  const year = Number(date.slice(0, 4));
  const start = date.slice(5) >= "04-01" ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export interface RulesFor {
  rules: FyRules;
  /** The table has no row for this year yet: the latest earlier year's rules stand in. */
  carried: boolean;
}

/** The rules for a sale on `date`; `null` before the table starts. */
export function rulesFor(
  date: string,
  table: readonly FyRules[] = CAPITAL_GAINS,
): RulesFor | null {
  const fy = fyOf(date);
  const exact = table.find((r) => r.fy === fy);
  if (exact) return { rules: exact, carried: false };
  const earlier = table.filter((r) => r.fy < fy).at(-1);
  return earlier ? { rules: earlier, carried: true } : null;
}
