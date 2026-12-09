/**
 * Statement cell text → values (ADR-0101). Dates are read in one format the caller names
 * (a preset's, or the one asked in the mapping step), never guessed: `03/04/2026` is
 * ambiguous between DD/MM and MM/DD, and only DD/MM is ever offered. Amounts are integer
 * paise by string arithmetic (`parseRupees`), never a float.
 */
import { type Paise, parseRupees } from "../money";

export const DATE_FORMATS = [
  "DD/MM/YYYY",
  "DD-MM-YYYY",
  "DD/MM/YY",
  "YYYY-MM-DD",
  "DD-Mon-YYYY",
  "DD Mon YYYY",
] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

/** The mapping step's default (ADR-0098 §9). */
export const DEFAULT_DATE_FORMAT: DateFormat = "DD/MM/YYYY";

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

/** An optional time after the date (`31/03/2026 14:05:09`, `2026-03-31T14:05`), ignored. */
const TIME = String.raw`(?:[ T]\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AaPp][Mm])?)?`;

const PATTERNS: Record<DateFormat, RegExp> = {
  "DD/MM/YYYY": new RegExp(String.raw`^(\d{1,2})/(\d{1,2})/(\d{4})${TIME}$`),
  "DD-MM-YYYY": new RegExp(String.raw`^(\d{1,2})-(\d{1,2})-(\d{4})${TIME}$`),
  "DD/MM/YY": new RegExp(String.raw`^(\d{1,2})/(\d{1,2})/(\d{2})${TIME}$`),
  "YYYY-MM-DD": new RegExp(String.raw`^(\d{4})-(\d{2})-(\d{2})${TIME}$`),
  "DD-Mon-YYYY": new RegExp(
    String.raw`^(\d{1,2})-([A-Za-z]{3,4})-(\d{4})${TIME}$`,
  ),
  "DD Mon YYYY": new RegExp(
    String.raw`^(\d{1,2}) ([A-Za-z]{3,4}),? (\d{4})${TIME}$`,
  ),
};

/**
 * A date cell in `format` → `YYYY-MM-DD`, or `null` if it isn't that format or isn't a
 * real day (31/02). Two-digit years are 2000–2099 (statements are recent).
 */
export function parseDate(raw: string, format: DateFormat): string | null {
  const m = PATTERNS[format].exec(raw.trim());
  if (!m) return null;
  if (format === "YYYY-MM-DD") return realDate(+m[1], +m[2], +m[3]);
  const year = format === "DD/MM/YY" ? 2000 + +m[3] : +m[3];
  const month = format.includes("Mon") ? monthOf(m[2]) : +m[2];
  return realDate(year, month, +m[1]);
}

/** `Jan`…`Dec` (any case), also `Sept`; 0 otherwise. */
function monthOf(name: string): number {
  const s = name.toLowerCase();
  if (s === "sept") return 9;
  return s.length === 3 ? MONTHS.indexOf(s) + 1 : 0;
}

function realDate(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2099 || m < 1 || m > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > last) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * A rupee amount cell → signed paise; `undefined` for a blank cell (or a lone `-`, as
 * banks print in an empty Debit column); `null` if it isn't an amount. Accepts Western or
 * Indian grouping (`1,23,456.78`), `₹` / `Rs.` / `INR`, a leading `-` or `(…)` for
 * negative, and a trailing `Dr` (negative) or `Cr` (positive). At most 2 decimals.
 */
export function parseAmount(raw: string): Paise | null | undefined {
  let s = raw.trim();
  if (s === "" || s === "-") return undefined;
  let negative = false;
  const suffix = /\s*(dr|cr)\.?$/i.exec(s);
  if (suffix) {
    negative = suffix[1].toLowerCase() === "dr";
    s = s.slice(0, suffix.index).trim();
  }
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) {
    if (suffix) return null;
    negative = true;
    s = paren[1].trim();
  }
  if (s.startsWith("-") || s.startsWith("+")) {
    if (suffix || paren) return null;
    negative = s[0] === "-";
    s = s.slice(1);
  }
  s = s.replace(/^(?:₹|rs\.?|inr)\s*/i, "");
  const paise = parseRupees(s);
  if (paise === null) return null;
  return negative && paise !== 0 ? -paise : paise;
}

/**
 * A Dr/Cr indicator column → the sign it gives an unsigned amount: `-1` for a debit
 * (money out), `1` for a credit, `null` if unrecognised.
 */
export function drCrSign(raw: string): 1 | -1 | null {
  const s = raw.trim().toLowerCase().replace(/[.\s]/g, "");
  if (["dr", "d", "debit", "withdrawal"].includes(s)) return -1;
  if (["cr", "c", "credit", "deposit"].includes(s)) return 1;
  return null;
}
