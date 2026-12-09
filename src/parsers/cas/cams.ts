/**
 * The CAMS + KFintech consolidated account statement (detailed CAS) → statement period,
 * investor and one entry per scheme held in a folio, with its transactions (ADR-0098 §2,
 * ADR-0100). Pure over `PdfLine[]`: no pdf.js, no network. Lines are read in order as a
 * small state machine; page headers and footers that repeat mid-folio are skipped.
 * Problems become shape-only `reasons` (never a name, folio, PAN or figure); it never throws.
 */
import type { Paise } from "@/domain/money";
import { toUnits } from "@/domain/units";
import {
  type CasTransaction,
  casDate,
  DATE,
  parseClosing,
  parseTransaction,
  plainOf,
} from "./cams-lines";
import { lineText, type PdfLine } from "./lines";

export type { CasTransaction, CasTxType } from "./cams-lines";

export type CasRegistrar = "CAMS" | "KFINTECH";

/** One scheme in one folio. A folio holding two schemes gives two entries. */
export type CasFolio = {
  amc: string;
  scheme: string;
  isin: string | null;
  folio: string;
  registrar: CasRegistrar | null;
  openingUnits: string | null;
  closingUnits: string | null;
  nav: string | null;
  navDate: string | null;
  /** Market value on the NAV date. */
  value: Paise | null;
  cost: Paise | null;
  transactions: CasTransaction[];
};

export type CamsStatement = {
  period: { from: string; to: string } | null;
  /** The PAN is never kept whole: only its last four characters. */
  investor: { name: string; panLast4?: string };
  folios: CasFolio[];
  reasons: string[];
};

const PERIOD = new RegExp(`(${DATE})\\s+to\\s+(${DATE})`, "i");
const PERIOD_LINE = new RegExp(
  `^(?:[A-Za-z ]+:?\\s*)?${DATE}\\s+to\\s+${DATE}$`,
  "i",
);
const NOISE = [
  /^Page\s+\d+\s+of\s+\d+$/i,
  /Consolidated\s+Account\s+Statement/i,
  /^Date\s+Transaction\b/i,
  /^\(INR\)/i,
];
const FOLIO = /Folio\s*No\.?\s*:?\s*([A-Z0-9]+(?:\s*\/\s*[A-Z0-9]+)?)/i;
const PAN = /PAN\s*:?\s*([A-Z]{5}\d{4}[A-Z])\b/;
const AMC = /^[A-Za-z0-9&.'() -]+Mutual Fund$/i;
const ISIN_TAG = /ISIN\s*:/i;
const ISIN = /ISIN\s*:\s*([A-Z]{2}[A-Z0-9]{9}\d)/;
const REGISTRAR = /Registrar\s*:?\s*(CAMS|KFINTECH|KFIN|KARVY)\b/i;
/** A CAMS scheme code before the name (`B92Z-`): letters and digits, at least one digit. */
const CODE = /^(?=[A-Za-z]*\d)[A-Za-z0-9]{1,12}\s?-\s?/;
const OPENING = /Opening Unit Balance\s*:?\s*(\S+)/i;
/** Closing-line parts that can wrap onto the next line. */
const CLOSING_PART = /NAV on|Market Value on|Cost Value/i;
const STATUS = /^(?:KYC|PAN)\s*:/i;

type Open = CasFolio & { header: string; closed: boolean };

function schemeName(pending: string[], prefix: string): string {
  const parts = [prefix];
  // A wrapped name: earlier lines back to the one starting with a scheme code (≤ 2).
  for (let j = pending.length - 1; j >= 0 && parts.length < 3; j--) {
    if (CODE.test(parts[0])) break;
    parts.unshift(pending[j]);
  }
  return parts
    .join(" ")
    .replace(CODE, "")
    .replace(/[\s-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function settleHeader(s: Open, n: number, reasons: string[]): void {
  const isin = ISIN.exec(s.header);
  s.isin = isin ? isin[1] : null;
  if (!isin) reasons.push(`Scheme ${n}: no ISIN`);
  const rta = REGISTRAR.exec(s.header)?.[1].toUpperCase();
  s.registrar = rta === "CAMS" ? "CAMS" : rta ? "KFINTECH" : null;
  s.header = "";
}

export function parseCams(lines: readonly PdfLine[]): CamsStatement {
  try {
    return run(Array.isArray(lines) ? lines : []);
  } catch {
    return {
      period: null,
      investor: { name: "" },
      folios: [],
      reasons: ["The statement could not be read"],
    };
  }
}

function run(lines: readonly PdfLine[]): CamsStatement {
  const reasons: string[] = [];
  const folios: Open[] = [];
  let period: CamsStatement["period"] = null;
  let name = "";
  let pan: string | undefined;
  let amc = "";
  let folio = "";
  let afterEmail = false;
  let expectHolder = false;
  let inHeader = false;
  let pending: string[] = [];
  let current: Open | null = null;

  lines.forEach((line, i) => {
    const t = lineText(line);
    if (!t) return;
    if (!period) {
      const p = PERIOD.exec(t);
      const from = p && casDate(p[1]);
      const to = p && casDate(p[2]);
      if (from && to) period = { from, to };
    }
    if (PERIOD_LINE.test(t) || NOISE.some((re) => re.test(t))) return;
    if (!pan) pan = PAN.exec(t)?.[1];
    if (STATUS.test(t)) return;
    if (/Email\s*Id\s*:/i.test(t)) {
      afterEmail = !folio;
      return;
    }
    if (afterEmail) {
      afterEmail = false;
      if (!name) name = t;
      return;
    }
    const f = FOLIO.exec(t);
    if (f) {
      folio = f[1].replace(/\s+/g, "");
      expectHolder = true;
      pending = [];
      return;
    }
    if (AMC.test(t) && !ISIN_TAG.test(t)) {
      amc = t;
      pending = [];
      return;
    }
    if (ISIN_TAG.test(t)) {
      if (current && !current.closed && inHeader)
        settleHeader(current, folios.length, reasons);
      const prefix = t.slice(0, t.search(ISIN_TAG));
      current = {
        amc,
        scheme: schemeName(pending, prefix),
        isin: null,
        folio,
        registrar: null,
        openingUnits: null,
        closingUnits: null,
        nav: null,
        navDate: null,
        value: null,
        cost: null,
        transactions: [],
        header: t,
        closed: false,
      };
      folios.push(current);
      if (!current.scheme) reasons.push(`Scheme ${folios.length}: no name`);
      if (!folio) reasons.push(`Scheme ${folios.length}: no folio number`);
      inHeader = true;
      expectHolder = false;
      pending = [];
      return;
    }
    const n = folios.length;
    const opening = OPENING.exec(t);
    if (opening) {
      if (!current || current.closed) {
        reasons.push(`Line ${i + 1}: an opening balance outside a scheme`);
        return;
      }
      if (inHeader) settleHeader(current, n, reasons);
      inHeader = false;
      current.openingUnits = plainOf(opening[1]);
      return;
    }
    if (/Closing Unit Balance/i.test(t)) {
      if (!current || current.closed) {
        reasons.push(`Line ${i + 1}: a closing balance outside a scheme`);
        return;
      }
      if (inHeader) settleHeader(current, n, reasons);
      inHeader = false;
      const c = parseClosing(t);
      Object.assign(current, {
        closingUnits: c.units,
        nav: c.nav,
        navDate: c.navDate,
        cost: c.cost,
        value: c.value,
        closed: true,
      });
      pending = [];
      return;
    }
    if (current?.closed && CLOSING_PART.test(t)) {
      const c = parseClosing(t);
      current.nav ??= c.nav;
      current.navDate ??= c.navDate;
      current.cost ??= c.cost;
      current.value ??= c.value;
      return;
    }
    if (inHeader && current) {
      current.header += ` ${t}`;
      return;
    }
    const tx = current && !current.closed ? parseTransaction(t) : null;
    if (tx && current) {
      if (tx.kind === "tx") current.transactions.push(tx.tx);
      else if (tx.kind === "bad") reasons.push(`Scheme ${n}: ${tx.reason}`);
      return;
    }
    if (current && !current.closed) return; // a wrapped description or a remark
    if (expectHolder && !CODE.test(t)) {
      expectHolder = false;
      if (!name) name = t;
      return;
    }
    pending.push(t);
  });

  for (const [k, s] of folios.entries()) check(s, k + 1, reasons);
  if (!period) reasons.unshift("No statement period");
  if (folios.length === 0) reasons.push("No scheme found");
  if (!name) reasons.push("No investor name");
  return {
    period,
    investor: pan ? { name, panLast4: pan.slice(-4) } : { name },
    folios: folios.map(({ header: _h, closed: _c, ...rest }) => rest),
    reasons,
  };
}

function check(s: Open, n: number, reasons: string[]): void {
  if (!s.closed) {
    reasons.push(`Scheme ${n}: no closing balance`);
    return;
  }
  if (s.closingUnits === null)
    reasons.push(`Scheme ${n}: closing units can't be read`);
  if (s.nav === null || s.navDate === null) reasons.push(`Scheme ${n}: no NAV`);
  if (s.value === null) reasons.push(`Scheme ${n}: no market value`);
  const last = s.transactions.filter((t) => t.balance !== null).pop()?.balance;
  if (last && s.closingUnits && toUnits(last) !== toUnits(s.closingUnits))
    reasons.push(`Scheme ${n}: closing units differ from the last balance`);
}
