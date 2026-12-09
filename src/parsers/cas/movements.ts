/**
 * CAS transactions → history movements (#259, ADR-0103). Lives with the parser, not in
 * `domain/import/history.ts`, because the domain never imports parsers; parsers already
 * depend on domain types. Broker tradebooks (#264) get an adapter of their own.
 */
import type { Movement, MovementType } from "@/domain/import/history";
import type { CasTransaction, CasTxType } from "./cams-lines";

const TYPES: Record<CasTxType, MovementType> = {
  purchase: "buy",
  sip: "buy",
  switchIn: "buy",
  dividendReinvest: "reinvest",
  redemption: "sell",
  switchOut: "sell",
  dividendPayout: "payout",
  stampDuty: "ignore",
  stt: "ignore",
  other: "ignore",
};

/** A row missing the units or amount its type needs becomes `ignore`, so the replay then
 * fails to reconcile instead of inventing a number. */
export function casMovements(rows: readonly CasTransaction[]): Movement[] {
  return rows.map((row) => {
    let type = TYPES[row.type];
    const needsUnits = type === "buy" || type === "sell" || type === "reinvest";
    if (
      (needsUnits && row.units === null) ||
      (type !== "ignore" && row.amount === null)
    )
      type = "ignore";
    return {
      date: row.date,
      type,
      units: row.units ?? "0",
      amount: row.amount ?? 0,
      description: row.description,
    };
  });
}
