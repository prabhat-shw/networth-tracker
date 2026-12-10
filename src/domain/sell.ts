/**
 * Recording a sell (#266, ADR-0105): the holding's units drop, its tax lots are consumed
 * FIFO (ADR-0063), and an `out` leg records the proceeds leaving it (ADR-0062). The realised
 * gain per sold part is an estimate under ADR-0082's rules, never tax advice. Pure and
 * integer-only: units 10⁻⁸ (bigint), money paise.
 */

import { consumeFifo, fifoOrder } from "./lots";
import type { Paise } from "./money";
import type { AssetData } from "./records/asset";
import type { TransactionData } from "./records/transaction";
import { lotGain, saleValues, type Term, taxClass } from "./tax/capital-gains";
import { rulesFor } from "./tax/rules";
import { formatUnits, toUnits } from "./units";

/** The asset kinds that hold units and may carry lots. */
export type PricedAsset = Extract<AssetData, { quantity: string }>;

export const isPriced = (data: AssetData): data is PricedAsset =>
  "quantity" in data && typeof data.quantity === "string";

export interface SellInput {
  /** A stored `quantity` string (read it with `readQuantity`). */
  units: string;
  date: string;
  /** Proceeds received, charges deducted. */
  amount: Paise;
}

/** One sold lot (or part of one) and its estimated gain. */
export interface SoldPart {
  quantity: string;
  acquired: string;
  cost: Paise;
  /** This part's share of the proceeds, by units. */
  proceeds: Paise;
  /** Taxable gain, grandfathering applied; a VDA loss counts as 0. */
  gain: Paise;
  term: Term;
}

export type SellProblem = "noUnits" | "oversell" | "beforeBought";

export type SellPlan =
  | {
      ok: true;
      /** The holding after the sell; save it under the same id. */
      data: PricedAsset;
      /** The proceeds leaving the holding; save it as a new `transaction`. */
      leg: TransactionData;
      /** Sold parts, oldest first; empty when the holding has no lots. */
      parts: SoldPart[];
      /** No lots, or no tax rules for the date: no gain can be estimated. */
      estimated: boolean;
      /** Every unit was sold: the holding stays, at 0 units and ₹0. */
      soldOut: boolean;
    }
  | { ok: false; problem: SellProblem };

/**
 * The writes for selling `input.units` of `data` (whose record id is `accountId`). The
 * manual `value` drops in proportion to the units sold, so an unpriced holding doesn't keep
 * counting what was sold; lots, when present, are rewritten by `consumeFifo`.
 */
export function planSell(
  data: PricedAsset,
  accountId: string,
  input: SellInput,
  description?: string,
): SellPlan {
  const sell = toUnits(input.units);
  const held = toUnits(data.quantity);
  if (sell <= BigInt(0)) return { ok: false, problem: "noUnits" };
  if (sell > held) return { ok: false, problem: "oversell" };

  const left = held - sell;
  const value = Number((BigInt(data.value) * left) / held);
  const { lots: _lots, ...rest } = data;
  let parts: SoldPart[] = [];
  let remaining: typeof data.lots;
  let estimated = false;
  if (data.lots) {
    const fifo = consumeFifo(data.lots, input.units);
    if (fifo.sold.some((l) => l.acquired > input.date))
      return { ok: false, problem: "beforeBought" };
    remaining = fifo.remaining.length > 0 ? fifo.remaining : undefined;
    const sold = fifoOrder(fifo.sold);
    const proceeds = saleValues(sold, input.amount);
    const cls = taxClass(data);
    const rules = rulesFor(input.date);
    estimated = cls !== null && rules !== null;
    parts = sold.map((lot, i) => {
      const p = proceeds[i] as Paise;
      const g =
        cls && rules
          ? lotGain(cls, lot, p, input.date, rules.rules)
          : { gain: p - lot.cost, term: "short" as const };
      return {
        quantity: lot.quantity,
        acquired: lot.acquired,
        cost: lot.cost,
        proceeds: p,
        gain: g.gain,
        term: g.term,
      };
    });
  }

  const next = {
    ...rest,
    quantity: formatUnits(left),
    value,
    asOf: input.date > data.asOf ? input.date : data.asOf,
    ...(remaining ? { lots: remaining } : {}),
  } as PricedAsset;
  return {
    ok: true,
    data: next,
    leg: {
      kind: "out",
      accountId,
      amount: input.amount,
      date: input.date,
      description: description ?? `Sold ${input.units} units`,
    },
    parts,
    estimated,
    soldOut: left === BigInt(0),
  };
}
