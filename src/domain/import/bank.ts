/**
 * Bank statement rows → legs on one bank account (#265, ADR-0098 §9, ADR-0110). A mapped
 * table (ADR-0108) gives one leg per row: a debit is `out`, a credit is `in`, the narration
 * is the description. The closing balance is the balance on the latest-dated row. The plan
 * against the picked account adds only legs it doesn't have (ADR-0098 §7) and moves its
 * value to the closing balance when the statement is newer. It never creates a record. Pure.
 */
import type { Paise } from "@/domain/money";
import type { ColumnMapping } from "./column-mapping";
import type { HistoryLeg } from "./history";
import { type LegKey, newLegs } from "./legs";
import {
  type DateFormat,
  drCrSign,
  parseAmount,
  parseDate,
} from "./statement-cells";

export const DESCRIPTION_MAX = 120;

export interface BankStatement {
  legs: HistoryLeg[];
  /** The balance after the latest-dated row, when the file has a balance column. */
  closing?: { value: Paise; asOf: string };
  /** One line per row that couldn't be read, naming the file's line, never its text. */
  problems: string[];
  /** Rows with neither a debit nor a credit (opening balance lines): not legs. */
  empty: number;
}

type Cell = (row: readonly string[], field: string) => string;

/** The signed amount of one row, `undefined` for none, or a problem. */
function amountOf(
  line: readonly string[],
  cell: Cell,
  signed: boolean,
): Paise | undefined | string {
  if (signed) {
    const amount = parseAmount(cell(line, "amount"));
    if (amount === null) return "amount";
    if (amount === undefined || amount === 0) return undefined;
    const flag = cell(line, "drCr");
    if (!flag) return amount;
    const sign = drCrSign(flag);
    return sign === null ? "debit or credit" : sign * Math.abs(amount);
  }
  const debit = parseAmount(cell(line, "debit"));
  const credit = parseAmount(cell(line, "credit"));
  if (debit === null) return "debit";
  if (credit === null) return "credit";
  const out = Math.abs(debit ?? 0);
  const inn = Math.abs(credit ?? 0);
  if (out && inn) return "row (both debit and credit)";
  return out ? -out : inn || undefined;
}

/** Reads a mapped bank table. Blank rows are skipped; unreadable rows are reported. */
export function readBankStatement(
  rows: readonly (readonly string[])[],
  mapping: ColumnMapping,
): BankStatement {
  const cols = mapping.columns;
  const cell: Cell = (row, field) =>
    cols[field] === undefined ? "" : (row[cols[field]] ?? "").trim();
  const format: DateFormat = mapping.dateFormat ?? "DD/MM/YYYY";
  const signed = mapping.preset === "bank-signed";
  const legs: HistoryLeg[] = [];
  const problems: string[] = [];
  const balances: { date: string; value: Paise | null }[] = [];
  let empty = 0;

  for (let r = mapping.headerRow + 1; r < rows.length; r++) {
    const line = rows[r];
    if (!line.some((c) => c.trim())) continue;
    const date = parseDate(cell(line, "date"), format);
    if (!date) {
      problems.push(`Line ${r + 1}: the date isn't ${format}.`);
      continue;
    }
    const amount = amountOf(line, cell, signed);
    if (typeof amount === "string") {
      problems.push(`Line ${r + 1}: unreadable ${amount}.`);
      continue;
    }
    if (cols.balance !== undefined) {
      const b = parseAmount(cell(line, "balance"));
      if (b !== undefined) balances.push({ date, value: b });
    }
    if (amount === undefined) {
      empty++;
      continue;
    }
    const description = cell(line, "narration")
      .replace(/\s+/g, " ")
      .slice(0, DESCRIPTION_MAX);
    legs.push({
      kind: amount < 0 ? "out" : "in",
      date,
      amount: Math.abs(amount),
      ...(description ? { description } : {}),
    });
  }
  const closing = closingOf(balances);
  return { legs, ...(closing ? { closing } : {}), problems, empty };
}

/**
 * The balance after the last movement of the latest day. Files run oldest or newest first:
 * if the first dated row is later than the last, the latest day's first row is its end.
 */
function closingOf(
  balances: readonly { date: string; value: Paise | null }[],
): BankStatement["closing"] {
  if (!balances.length) return undefined;
  const newestFirst = balances[0].date > balances[balances.length - 1].date;
  const latest = balances.reduce((d, b) => (b.date > d ? b.date : d), "");
  const onLatest = balances.filter((b) => b.date === latest);
  const pick = newestFirst ? onLatest[0] : onLatest[onLatest.length - 1];
  if (pick.value === null || pick.value < 0) return undefined;
  return { value: pick.value, asOf: latest };
}

export interface BankAccountState {
  id: string;
  value: Paise;
  asOf: string;
  legs: readonly LegKey[];
}

export interface BankPlan {
  add: HistoryLeg[];
  /** Legs the account already has. */
  have: number;
  /** The new value and date, when the statement's closing balance is newer and differs. */
  balance?: { value: Paise; asOf: string };
  /** Why the balance is left alone, for the review. */
  balanceNote?: string;
}

/** What importing `statement` onto `account` would change. */
export function planBank(
  statement: BankStatement,
  account: BankAccountState,
): BankPlan {
  const add = newLegs(account.legs, statement.legs, account.id);
  const plan: BankPlan = { add, have: statement.legs.length - add.length };
  const c = statement.closing;
  if (!c)
    plan.balanceNote = "The file has no closing balance, so the value stays.";
  else if (c.asOf < account.asOf)
    plan.balanceNote = "The account's value is newer than this statement.";
  else if (c.value !== account.value || c.asOf !== account.asOf)
    plan.balance = c;
  return plan;
}
