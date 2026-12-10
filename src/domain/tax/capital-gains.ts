/**
 * Post-tax net worth (#28, ADR-0082): the capital-gains tax the household would owe if it
 * sold every priced holding today, from its tax lots (ADR-0063) and the FY rule table
 * (`rules.ts`). An estimate, never tax advice. Pure and integer-only: money is paise, rates
 * basis points, units 10⁻⁸ (bigint).
 */
import { fifoOrder } from "../lots";
import { type Paise, splitByWeight } from "../money";
import type { AssetData } from "../records/asset";
import type { Lot } from "../records/common";
import { sumUnits, toUnits } from "../units";
import {
  DEFAULT_SLAB_BPS,
  type FyRules,
  fyOf,
  type Rate,
  rulesFor,
  type TaxClass,
} from "./rules";

export type Term = "long" | "short";

/** One asset in net worth with today's value (a price's, else the manual one). */
export interface TaxHolding {
  data: AssetData;
  value: Paise;
  /** A fund's AMFI scheme category, when the day's universe lists it (ADR-0104). */
  category?: string;
}

/** One class and term across the household. */
export interface TaxLine {
  cls: TaxClass;
  term: Term;
  rate: Rate;
  /** Net gain that tax is due on, before the exemption; never below 0. */
  gain: Paise;
  /** Exempt per person before the rate applies (long-term equity). */
  exemption: Paise;
  tax: Paise;
}

export interface TaxEstimate {
  fy: string;
  /** No row for this year yet: an earlier year's rules were used. */
  carried: boolean;
  slabBps: number;
  total: Paise;
  /** Each owner's tax, exemption applied per person; sums to `total`. */
  byMember: ReadonlyMap<string, Paise>;
  /** Non-zero lines, in table order. */
  lines: TaxLine[];
  /** Priced holdings with lots, which the estimate covers. */
  covered: number;
  /** Priced holdings without lots: no cost basis, so no tax is counted on them. */
  withoutLots: number;
}

const OTHER_FUND =
  /fund of funds?|\bfof\b|international|global|overseas|nasdaq|s&p|\bus\b|gold|silver|commodit/i;
const DEBT_FUND =
  /liquid|debt|gilt|bond|money market|overnight|duration|corporate|banking (and|&) psu|credit risk|floater|income|treasury|fixed maturity|\bfmp\b|target maturity|ultra short|conservative/i;

/**
 * AMFI scheme category → tax class (ADR-0104), first match wins. `undefined` where the
 * category alone can't tell (index funds, other ETFs, thematic, solution-oriented, domestic
 * FoF): the fund's name decides those.
 */
const CATEGORY_CLASS: readonly [RegExp, TaxClass | null][] = [
  [/overseas|gold|silver/i, "other"],
  [/^debt scheme|^income$|conservative hybrid/i, "debt"],
  [/balanced hybrid|multi asset/i, "other"],
  [
    /aggressive hybrid|arbitrage|equity savings|balanced advantage|dynamic asset/i,
    "equity",
  ],
  [/sectoral|thematic/i, null],
  [/^equity scheme|^elss$/i, "equity"],
];

/** The tax class an AMFI category implies, or `undefined` when the name must decide. */
export function taxClassOfCategory(category: string): TaxClass | undefined {
  const hit = CATEGORY_CLASS.find(([re]) => re.test(category.trim()));
  return hit?.[1] ?? undefined;
}

/**
 * The tax class of an asset, or `null` for kinds this estimate doesn't tax. A fund's class
 * comes from its AMFI category when known, else from its name: anything not plainly debt,
 * gold or overseas is taken as equity-oriented, the commonest household fund.
 */
export function taxClass(data: AssetData, category?: string): TaxClass | null {
  switch (data.kind) {
    case "crypto":
      return "vda";
    case "mutualFund":
      return (
        (category ? taxClassOfCategory(category) : undefined) ??
        (OTHER_FUND.test(data.name)
          ? "other"
          : DEBT_FUND.test(data.name)
            ? "debt"
            : "equity")
      );
    case "stock":
    case "usStock":
    case "rsu":
      return data.instrument.source === "nse" ||
        data.instrument.source === "bse"
        ? "equity"
        : "other";
    default:
      return null;
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `date` plus `months`, the day clamped to the month's end (31 Jan + 1 → 28/29 Feb). */
export function addMonths(date: string, months: number): string {
  const m0 = Number(date.slice(5, 7)) - 1 + months;
  const year = Number(date.slice(0, 4)) + Math.floor(m0 / 12);
  const month = ((m0 % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${pad(month + 1)}-${pad(Math.min(Number(date.slice(8, 10)), last))}`;
}

/** What each lot would fetch today: `value` by units, the remainder on the last lot. */
export function saleValues(lots: readonly Lot[], value: Paise): Paise[] {
  const whole = sumUnits(lots);
  if (whole === BigInt(0)) return lots.map(() => 0);
  let left = value;
  return lots.map((lot, i) => {
    if (i === lots.length - 1) return left;
    const part = Number((BigInt(value) * toUnits(lot.quantity)) / whole);
    left -= part;
    return part;
  });
}

interface LotGain {
  cls: TaxClass;
  term: Term;
  gain: Paise;
}

export function lotGain(
  cls: TaxClass,
  lot: Lot,
  sale: Paise,
  today: string,
  rules: FyRules,
): LotGain {
  const rule = rules.classes[cls];
  // Grandfathering: equity bought by 31 Jan 2018 counts from that day's value, capped at the sale.
  const cost =
    cls === "equity" && lot.fmv2018 !== undefined
      ? Math.max(lot.cost, Math.min(lot.fmv2018, sale))
      : lot.cost;
  const specified = cls === "debt" && lot.acquired >= rules.specifiedFrom;
  const long =
    !specified &&
    rule.longAfterMonths !== null &&
    today > addMonths(lot.acquired, rule.longAfterMonths);
  const gain = sale - cost;
  return {
    cls,
    term: long ? "long" : "short",
    gain: rule.noSetOff ? Math.max(gain, 0) : gain,
  };
}

const rateBps = (rate: Rate, slabBps: number) =>
  rate === "slab" ? slabBps : rate;

/** `gain × rate × (1 + cess)`, rounded half-up to the paisa once. */
function taxOn(gain: Paise, bps: number, cessBps: number): Paise {
  if (gain <= 0) return 0;
  const n = BigInt(gain) * BigInt(bps) * BigInt(10_000 + cessBps);
  const d = BigInt(100_000_000);
  return Number((n * BigInt(2) + d) / (d * BigInt(2)));
}

const KEYS = (["equity", "debt", "other", "vda"] as const).flatMap((cls) =>
  (["long", "short"] as const).map((term) => ({ cls, term })),
);

/**
 * The tax due if every priced holding were sold on `today` (an IST `YYYY-MM-DD`). Gains split
 * by ownership share; each person nets gains and losses within a class and term, takes the
 * equity exemption once, and pays at the table's rate plus cess. `null` before the table
 * starts. `slabBps` is the assumed income-tax slab for slab-rate gains.
 */
export function estimateTax(
  holdings: readonly TaxHolding[],
  today: string,
  slabBps: number = DEFAULT_SLAB_BPS,
  table?: readonly FyRules[],
): TaxEstimate | null {
  const found = rulesFor(today, table);
  if (!found) return null;
  const { rules } = found;
  // member → "cls:term" → net gain
  const nets = new Map<string, Map<string, Paise>>();
  let covered = 0;
  let withoutLots = 0;
  for (const { data, value, category } of holdings) {
    const cls = taxClass(data, category);
    if (!cls || !data.includeInNetWorth) continue;
    const held = "lots" in data ? data.lots : undefined;
    if (!held) {
      withoutLots++;
      continue;
    }
    covered++;
    const lots = fifoOrder(held);
    const sales = saleValues(lots, value);
    const weights = data.owners.map((o) => ({
      key: o.memberId,
      weight: o.shareBps,
    }));
    lots.forEach((lot, i) => {
      const g = lotGain(cls, lot, sales[i] as Paise, today, rules);
      for (const [member, part] of splitByWeight(g.gain, weights)) {
        const own = nets.get(member) ?? new Map<string, Paise>();
        const key = `${g.cls}:${g.term}`;
        own.set(key, (own.get(key) ?? 0) + part);
        nets.set(member, own);
      }
    });
  }

  const byMember = new Map<string, Paise>();
  const lines = KEYS.map(({ cls, term }) => {
    const rule = rules.classes[cls];
    const rate = term === "long" ? rule.longRate : rule.shortRate;
    let gain = 0;
    let tax = 0;
    for (const [member, own] of nets) {
      const net = Math.max(own.get(`${cls}:${term}`) ?? 0, 0);
      const taxable = term === "long" ? Math.max(net - rule.exemption, 0) : net;
      const due = taxOn(taxable, rateBps(rate, slabBps), rules.cessBps);
      gain += net;
      tax += due;
      byMember.set(member, (byMember.get(member) ?? 0) + due);
    }
    const exemption = term === "long" ? rule.exemption : 0;
    return { cls, term, rate, gain, exemption, tax };
  }).filter((l) => l.gain > 0);

  return {
    fy: fyOf(today),
    carried: found.carried,
    slabBps,
    total: lines.reduce((t, l) => t + l.tax, 0),
    byMember,
    lines,
    covered,
    withoutLots,
  };
}
