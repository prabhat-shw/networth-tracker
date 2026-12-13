/**
 * Declared rates as data (#295, ADR-0114), like `CAPITAL_GAINS`: a new rate is a new row
 * here, never an edit to logic. Rates are integer basis points (7.1% = 710), per annum.
 * Each row runs from `from` until the next row starts. `through` is the last day a rate has
 * been declared for; past it the last rate is carried forward and flagged.
 *
 * Sources (ADR-0114): small savings from the Ministry of Finance (DEA) quarterly office
 * memoranda, as reported for each change; EPF from EPFO's "Rate of interest on PF
 * accumulations since 1952" table and its yearly credit circulars.
 */

/** Kinds whose rate the government or EPFO declares for a period. */
export type RateKind = "ppf" | "epf" | "ssy" | "nsc" | "kvp" | "scss";

/** Small savings are declared per quarter (from April 2016); EPF per financial year. */
export type RatePeriod = "quarter" | "fy";

export interface RateRow {
  /** The first day of the period the rate starts in, `YYYY-MM-DD`. */
  from: string;
  bps: number;
}

export interface RateSeries {
  period: RatePeriod;
  /** Oldest first, each `from` a period start. */
  rows: readonly RateRow[];
  /** The last day a declared rate covers: a period end. */
  through: string;
}

/** Small savings declared through Oct–Dec 2026 (OM of 30 Sep 2026: all unchanged). */
const SMALL_SAVINGS_THROUGH = "2026-12-31";

export const RATES: Readonly<Record<RateKind, RateSeries>> = {
  ppf: {
    period: "quarter",
    rows: [{ from: "2020-04-01", bps: 710 }],
    through: SMALL_SAVINGS_THROUGH,
  },
  ssy: {
    period: "quarter",
    rows: [
      { from: "2020-04-01", bps: 760 },
      { from: "2023-04-01", bps: 800 },
      { from: "2024-01-01", bps: 820 },
    ],
    through: SMALL_SAVINGS_THROUGH,
  },
  nsc: {
    period: "quarter",
    rows: [
      { from: "2020-04-01", bps: 680 },
      { from: "2023-01-01", bps: 700 },
      { from: "2023-04-01", bps: 770 },
    ],
    through: SMALL_SAVINGS_THROUGH,
  },
  kvp: {
    period: "quarter",
    rows: [
      { from: "2020-04-01", bps: 690 },
      { from: "2022-10-01", bps: 700 },
      { from: "2023-01-01", bps: 720 },
      { from: "2023-04-01", bps: 750 },
    ],
    through: SMALL_SAVINGS_THROUGH,
  },
  scss: {
    period: "quarter",
    rows: [
      { from: "2020-04-01", bps: 740 },
      { from: "2022-10-01", bps: 760 },
      { from: "2023-01-01", bps: 800 },
      { from: "2023-04-01", bps: 820 },
    ],
    through: SMALL_SAVINGS_THROUGH,
  },
  epf: {
    period: "fy",
    rows: [
      { from: "2008-04-01", bps: 850 },
      { from: "2010-04-01", bps: 950 },
      { from: "2011-04-01", bps: 825 },
      { from: "2012-04-01", bps: 850 },
      { from: "2013-04-01", bps: 875 },
      { from: "2015-04-01", bps: 880 },
      { from: "2016-04-01", bps: 865 },
      { from: "2017-04-01", bps: 855 },
      { from: "2018-04-01", bps: 865 },
      { from: "2019-04-01", bps: 850 },
      { from: "2021-04-01", bps: 810 },
      { from: "2022-04-01", bps: 815 },
      { from: "2023-04-01", bps: 825 },
    ],
    // FY 2025-26 declared at 8.25%; FY 2026-27 not yet.
    through: "2026-03-31",
  },
};
