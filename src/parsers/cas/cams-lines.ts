/**
 * One CAMS/KFintech CAS text line → a value (ADR-0100): dates, signed figures, transaction
 * rows, the closing-balance line and the transaction type. Pure string arithmetic: amounts
 * become integer paise, units and NAVs stay decimal strings, nothing passes through a float.
 */
import { type Paise, parseRupees, ungroup } from "@/domain/money";
import { QUANTITY } from "@/domain/units";

export type CasTxType =
  | "purchase"
  | "sip"
  | "switchIn"
  | "redemption"
  | "switchOut"
  | "dividendPayout"
  | "dividendReinvest"
  | "stampDuty"
  | "stt"
  | "other";

export type CasTransaction = {
  /** `YYYY-MM-DD`. */
  date: string;
  type: CasTxType;
  description: string;
  /** Signed as printed: negative (parentheses or `-`) is money out of the fund. */
  amount: Paise | null;
  /** Signed units, ≤ 8 decimals; negative for a redemption or switch out. */
  units: string | null;
  nav: string | null;
  /** The unit balance after this row. */
  balance: string | null;
};

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
export const DATE = String.raw`\d{1,2}-[A-Za-z]{3}-\d{4}`;

/** `01-Apr-2024` → `2024-04-01`, or null if it isn't a real date. */
export function casDate(raw: string): string | null {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
  if (month === 0) return null;
  const iso = `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(iso)
    ? iso
    : null;
}

/** A printed figure: digits with a decimal point, maybe grouped, `-` or `( )` for negative. */
const FIGURE = /^(\()?(-)?([\d,]*\d\.\d+)(\))?$/;

function figure(raw: string): { negative: boolean; body: string } | null {
  const m = FIGURE.exec(raw.trim());
  if (!m || Boolean(m[1]) !== Boolean(m[4])) return null;
  const body = ungroup(m[3]);
  return body === null ? null : { negative: Boolean(m[1] || m[2]), body };
}

export const isFigure = (raw: string) => figure(raw) !== null;

/** `(1,23,456.78)` → −12345678 paise. */
export function amountOf(raw: string): Paise | null {
  const f = figure(raw);
  const paise = f ? parseRupees(f.body) : null;
  if (paise === null || !f) return null;
  return f.negative && paise !== 0 ? -paise : paise;
}

/** `(123.456)` → `"-123.456"`: units ≤ 8 decimals, trailing zeros kept as printed. */
export function unitsOf(raw: string): string | null {
  const f = figure(raw);
  if (!f || !QUANTITY.test(f.body)) return null;
  return f.negative && /[1-9]/.test(f.body) ? `-${f.body}` : f.body;
}

/** A NAV or unit balance: unsigned, ≤ 8 decimals. */
export function plainOf(raw: string): string | null {
  const f = figure(raw);
  return f && !f.negative && QUANTITY.test(f.body) ? f.body : null;
}

/**
 * The transaction type from the description (ADR-0100 lists the rules). Order matters:
 * taxes first, then reversals, dividends, switches, withdrawals, SIPs, purchases.
 */
export function classify(description: string, units: string | null): CasTxType {
  const d = description.toLowerCase();
  const out = units?.startsWith("-") ?? false;
  if (/stamp\s*duty/.test(d)) return "stampDuty";
  if (/\bstt\b|securities transaction tax/.test(d)) return "stt";
  if (/revers|reject|\btds\b/.test(d)) return "other";
  if (/dividend|idcw|\bdiv\b/.test(d))
    return /reinvest/.test(d) ? "dividendReinvest" : "dividendPayout";
  if (/switch|lateral shift|\bstp\b|systematic transfer/.test(d)) {
    const move =
      /(?:switch|shift|stp|transfer)[\s-]*(?:over[\s-]*)?(in|out)\b/.exec(d);
    if (move) return move[1] === "in" ? "switchIn" : "switchOut";
    if (/\bfrom\b/.test(d)) return "switchIn";
    if (/\bto\b/.test(d)) return "switchOut";
    return out ? "switchOut" : "switchIn";
  }
  if (/redemption|redeem|withdrawal|\bswp\b/.test(d)) return "redemption";
  if (/\bsip\b|systematic|instal+ment/.test(d)) return "sip";
  if (/purchase|subscription|\bnfo\b|new fund offer/.test(d)) return "purchase";
  return "other";
}

export type TxParse =
  | { kind: "tx"; tx: CasTransaction }
  | { kind: "note" }
  | { kind: "bad"; reason: string };

const TX_LINE = new RegExp(`^(${DATE})\\s+(.*)$`);

/**
 * A row `date description [amount units nav balance]`. Four figures is a unit movement,
 * one is a cash line (stamp duty, STT, a payout). None is an informational note
 * (`*** Address updated ***`). Returns null when the line doesn't start with a date.
 */
export function parseTransaction(text: string): TxParse | null {
  const m = TX_LINE.exec(text);
  if (!m) return null;
  const date = casDate(m[1]);
  if (!date)
    return { kind: "bad", reason: "a transaction date is not a real date" };
  const tokens = m[2].split(" ");
  const figures: string[] = [];
  while (
    figures.length < 4 &&
    tokens.length &&
    isFigure(tokens[tokens.length - 1])
  )
    figures.unshift(tokens.pop() as string);
  const description = tokens.join(" ").replace(/^\**\s*|\s*\**$/g, "");
  if (figures.length === 0) return { kind: "note" };
  if (figures.length !== 1 && figures.length !== 4)
    return {
      kind: "bad",
      reason: `a transaction has ${figures.length} figures`,
    };
  const amount = amountOf(figures[0]);
  const [units, nav, balance] =
    figures.length === 4
      ? [unitsOf(figures[1]), plainOf(figures[2]), plainOf(figures[3])]
      : [null, null, null];
  if (amount === null || (figures.length === 4 && (!units || !nav || !balance)))
    return { kind: "bad", reason: "a transaction figure can't be read" };
  return {
    kind: "tx",
    tx: {
      date,
      type: classify(description, units),
      description,
      amount,
      units,
      nav,
      balance,
    },
  };
}

export type Closing = {
  units: string | null;
  nav: string | null;
  navDate: string | null;
  cost: Paise | null;
  value: Paise | null;
};

const NUM = String.raw`\(?-?[\d,]*\d(?:\.\d+)?\)?`;
const INR = String.raw`(?:INR|Rs\.?|₹)?\s*`;
const CLOSING = new RegExp(`Closing Unit Balance\\s*:?\\s*(${NUM})`, "i");
const NAV = new RegExp(`NAV on (${DATE})\\s*:?\\s*${INR}(${NUM})`, "i");
const COST = new RegExp(`(?:Total )?Cost Value\\s*:?\\s*${INR}(${NUM})`, "i");
const MARKET = new RegExp(
  `Market Value on (${DATE})\\s*:?\\s*${INR}(${NUM})`,
  "i",
);

/** The parts of `Closing Unit Balance: … NAV on …: INR … Market Value on …: INR …`. */
export function parseClosing(text: string): Closing {
  const units = CLOSING.exec(text);
  const nav = NAV.exec(text);
  const cost = COST.exec(text);
  return {
    units: units ? plainOf(units[1]) : null,
    nav: nav ? plainOf(nav[2]) : null,
    navDate: nav ? casDate(nav[1]) : null,
    cost: cost ? amountOf(cost[1]) : null,
    value: marketValue(text),
  };
}

function marketValue(text: string): Paise | null {
  const m = MARKET.exec(text);
  return m ? amountOf(m[2]) : null;
}
