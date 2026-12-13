/**
 * Accrued values for declared-rate and fixed-rate holdings (#296, ADR-0113, ADR-0115): what
 * a PPF, EPF, SSY, NSC, KVP, SCSS, FD or RD is worth on `today`, grown from the record's own
 * `value` on its `asOf`. Pure; `null` when the record lacks what its estimate needs, and its
 * value then stays manual.
 */
import type { Paise } from "../money";
import { rateOn } from "../rates/rate-on";
import { RATES } from "../rates/table";
import type { AssetData } from "../records/asset";
import type { TransactionData } from "../records/transaction";
import { addMonths } from "./calendar";
import { type Accrual, grow } from "./growth";
import { chitFund, moneyLent } from "./lending";
import { monthlyAccrual } from "./monthly";

export type { Accrual } from "./growth";

/** The parts of a leg accrual reads: only the record's own legs are passed in. */
export type Leg = Pick<TransactionData, "kind" | "amount" | "date">;

/** Legs grouped by the account they move money in or out of. */
export function legsByAccount(
  legs: readonly TransactionData[],
): Map<string, Leg[]> {
  const out = new Map<string, Leg[]>();
  for (const l of legs) {
    const list = out.get(l.accountId);
    if (list) list.push(l);
    else out.set(l.accountId, [l]);
  }
  return out;
}

/** SCSS pays out on 1 Apr, 1 Jul, 1 Oct and 1 Jan: a calendar clock. */
const CALENDAR = "2000-01-01";

const PAYOUT_MONTHS = { monthly: 1, quarterly: 3, yearly: 12 } as const;

type Of<K extends AssetData["kind"]> = Extract<AssetData, { kind: K }>;

/** Grows `base` from `asOf` to today, or to maturity once it has passed. */
function fixed(
  data: { value: Paise; asOf: string },
  today: string,
  opts: {
    anchor: string;
    bps: number;
    stepMonths: number;
    payout: boolean;
    maturity?: string;
    flows?: readonly { date: string; amount: Paise }[];
    carried?: boolean;
  },
): Accrual {
  const to = opts.maturity && opts.maturity < today ? opts.maturity : today;
  const carried = opts.carried ?? false;
  if (to <= data.asOf)
    return { value: data.value, through: data.asOf, carried };
  return {
    value: grow({ ...opts, base: data.value, from: data.asOf, to }),
    through: to,
    carried,
  };
}

function fixedDeposit(d: Of<"fixedDeposit">, today: string): Accrual | null {
  if (d.interestBps === undefined || !d.startDate) return null;
  const cumulative = d.payout === "cumulative";
  return fixed(d, today, {
    anchor: d.startDate,
    bps: d.interestBps,
    stepMonths: d.payout === "cumulative" ? 3 : PAYOUT_MONTHS[d.payout],
    payout: !cumulative,
    maturity: d.autoRenew ? undefined : d.maturityDate,
  });
}

/** Instalments are assumed paid on each monthly anniversary until maturity (ADR-0115). */
function recurringDeposit(
  d: Of<"recurringDeposit">,
  today: string,
): Accrual | null {
  if (d.interestBps === undefined || !d.startDate) return null;
  const flows: { date: string; amount: Paise }[] = [];
  for (let k = 1; ; k++) {
    const date = addMonths(d.startDate, k);
    if (date > today || (d.maturityDate && date >= d.maturityDate)) break;
    flows.push({ date, amount: d.instalment });
  }
  return fixed(d, today, {
    anchor: d.startDate,
    bps: d.interestBps,
    stepMonths: 3,
    payout: false,
    maturity: d.maturityDate,
    flows,
  });
}

/** NSC and KVP compound yearly to maturity; SCSS pays out each calendar quarter. */
function smallSavings(
  d: Of<"smallSavings">,
  today: string,
  table: typeof RATES,
): Accrual | null {
  const on = d.startDate ?? d.asOf;
  let bps = d.interestBps;
  let carried = false;
  if (bps === undefined) {
    // Locked at purchase: the rate declared on the start date (ADR-0113 §5).
    const rate = rateOn(d.scheme, on, table);
    if (!rate) return null;
    bps = rate.bps;
    carried = rate.carried;
  }
  if (d.scheme === "scss")
    return fixed(d, today, {
      anchor: CALENDAR,
      bps,
      stepMonths: 3,
      payout: true,
      maturity: d.maturityDate,
      carried,
    });
  if (!d.startDate) return null;
  return fixed(d, today, {
    anchor: d.startDate,
    bps,
    stepMonths: 12,
    payout: false,
    maturity: d.maturityDate,
    carried,
  });
}

/**
 * What `data` is worth on `today`, or `null` when its kind isn't accrued or a field it needs
 * is missing. `legs` are the record's own, and only PPF, SSY, EPF and money lent read them:
 * the other kinds take one deposit or a fixed instalment.
 */
export function accrue(
  data: AssetData,
  legs: readonly Leg[],
  today: string,
  table = RATES,
): Accrual | null {
  if (today < data.asOf) return null;
  const flows = legs.map((l) => ({
    date: l.date,
    amount: l.kind === "in" ? l.amount : -l.amount,
  }));
  const base = { base: data.value, asOf: data.asOf, today, flows };
  switch (data.kind) {
    case "ppf":
      return monthlyAccrual({ ...base, kind: "ppf" }, table);
    case "sukanyaSamriddhi":
      return monthlyAccrual(
        { ...base, kind: "ssy", stopAfter: data.maturityDate },
        table,
      );
    case "epf":
      return monthlyAccrual({ ...base, kind: "epf" }, table);
    case "fixedDeposit":
      return fixedDeposit(data, today);
    case "recurringDeposit":
      return recurringDeposit(data, today);
    case "smallSavings":
      return smallSavings(data, today, table);
    case "moneyLent":
      return moneyLent(data, flows, today);
    case "chitFund":
      return chitFund(data, today);
    default:
      return null;
  }
}
