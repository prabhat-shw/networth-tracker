/**
 * The NSDL/CDSL CAS output types, and the parts of the statement that aren't holdings
 * (ADR-0102): the statement date, the investor's name and PAN, and the demat account lines.
 * The PAN and ids never leave this file whole: only their last four characters do.
 */
import type { Paise } from "@/domain/money";
import { anyDate, DATE_TOKEN, type HoldingKind } from "./depository-rows";

export type DematHolding = {
  isin: string;
  name: string;
  kind: HoldingKind;
  /** Shares or units, ≤ 8 decimals. */
  quantity: string;
  price?: string;
  value: Paise;
};

export type DematAccount = {
  depository: "NSDL" | "CDSL";
  /** Ids are never kept whole: only their last four characters. */
  dpIdLast4: string;
  clientIdLast4: string;
  holdings: DematHolding[];
};

/** Fund units held with the AMC's registrar, not in demat. */
export type DematFolio = {
  amc?: string;
  scheme: string;
  isin: string;
  folio: string;
  units: string;
  nav?: string;
  value: Paise;
};

export type DepositoryStatement = {
  /** `YYYY-MM-DD`: the period's end, or the "as on" date. */
  statementDate: string | null;
  investor: { name: string; panLast4?: string };
  accounts: DematAccount[];
  folios: DematFolio[];
  reasons: string[];
};

const PERIOD = new RegExp(`(${DATE_TOKEN})\\s+to\\s+(${DATE_TOKEN})`, "i");
const AS_ON = new RegExp(`as\\s+on\\s*:?\\s*(${DATE_TOKEN})`, "i");

/** The period's end date on a line, else its "as on" date. */
export function statementDateIn(t: string): string | null {
  const p = PERIOD.exec(t);
  const a = AS_ON.exec(t);
  return (p && anyDate(p[2])) || (a && anyDate(a[1])) || null;
}

const PAN = /PAN\s*:?\s*([A-Z]{5}\d{4}[A-Z])\b/;
const NAME_TAG =
  /^(?:Name|(?:Sole|First)\s+Holder(?:'s)?(?:\s+Name)?|Account\s+Holder|Investor\s+Name)\s*:\s*(.+)$/i;
const NAME_LIKE = /^[A-Za-z][A-Za-z.' ]{1,79}$/;
/** An all-capitals line with no digits: a holder's name in the address block. */
const CAPS_LINE = /^[A-Z][A-Z.' ]{2,79}$/;

/**
 * Reads the investor, line by line: a `Name:` tag; the text before `PAN:` on its line; or,
 * when the PAN stands alone, the last all-capitals line before it (the address block).
 */
export class InvestorReader {
  name = "";
  pan: string | undefined;
  private candidate = "";

  read(t: string, early: boolean): void {
    if (!this.pan) {
      const m = PAN.exec(t);
      if (m) {
        this.pan = m[1];
        const before = t.slice(0, m.index).replace(/[\s(:,-]+$/, "");
        if (!this.name && NAME_LIKE.test(before) && !/\bName$/i.test(before))
          this.name = before;
        if (!this.name && !before) this.name = this.candidate;
      } else if (early && CAPS_LINE.test(t)) this.candidate = t;
    }
    const tag = this.name ? null : NAME_TAG.exec(t);
    if (tag) {
      const n = tag[1].replace(/\s*\(?\s*PAN\b.*$/i, "").trim();
      if (NAME_LIKE.test(n)) this.name = n;
    }
  }

  result(): { name: string; panLast4?: string } {
    return this.pan
      ? { name: this.name, panLast4: this.pan.slice(-4) }
      : { name: this.name };
  }
}

/** `DP ID: IN300000 Client ID: 12345678`, or CDSL's 16-digit `BO ID`. */
const DP_CLIENT =
  /DP\s*ID\s*:?\s*(IN\d{6}|\d{8})\b.*?Client\s*ID\s*:?\s*(\d{8})\b/i;
const BO_ID = /BO\s*ID\s*:?\s*(\d{16})\b/i;

export type AccountLine = {
  /** The whole ids, to find the account again; dropped from the output. */
  key: string;
  depository: "NSDL" | "CDSL";
  dpIdLast4: string;
  clientIdLast4: string;
};

/** A demat account line: `IN` + 6 digits is an NSDL DP; 8 digits or a BO ID is CDSL. */
export function accountIn(t: string): AccountLine | null {
  const pair = DP_CLIENT.exec(t);
  if (pair)
    return {
      key: pair[1] + pair[2],
      depository: /^IN/i.test(pair[1]) ? "NSDL" : "CDSL",
      dpIdLast4: pair[1].slice(-4),
      clientIdLast4: pair[2].slice(-4),
    };
  const bo = BO_ID.exec(t);
  if (bo)
    return {
      key: bo[1],
      depository: "CDSL",
      dpIdLast4: bo[1].slice(4, 8),
      clientIdLast4: bo[1].slice(-4),
    };
  return null;
}
