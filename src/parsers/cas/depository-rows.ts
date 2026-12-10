/**
 * One NSDL/CDSL CAS line → its parts (ADR-0102): dates, the ISIN and its kind, a holding
 * row's cells, and the quantity × price = value check that says which printed figures are
 * the holding's. Pure string and bigint arithmetic: no float touches a figure.
 */
import { type Paise, parseRupees, ungroup } from "@/domain/money";
import { QUANTITY, toUnits } from "@/domain/units";
import { casDate } from "./cams-lines";
import type { PdfLine } from "./lines";

export type HoldingKind = "equity" | "mutualFund" | "bond" | "other";

/** `01-Apr-2024`, `01-04-2024` or `01/04/2024`. */
export const DATE_TOKEN = String.raw`\d{1,2}[-/](?:[A-Za-z]{3}|\d{1,2})[-/]\d{4}`;

/** Any of the `DATE_TOKEN` forms → `YYYY-MM-DD`, or null if it isn't a real date. */
export function anyDate(raw: string): string | null {
  const named = casDate(raw.replace(/\//g, "-"));
  if (named) return named;
  const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(iso)
    ? iso
    : null;
}

/** Two letters, nine letters or digits with at least one digit, a check digit. */
const ISIN = /\b([A-Z]{2}(?=[A-Z]{0,8}\d)[A-Z0-9]{9}\d)\b/;

export function isinIn(text: string): string | null {
  return ISIN.exec(text)?.[1] ?? null;
}

/**
 * The kind from the ISIN, else from the section heading. `INF` is a fund unit (ETFs too);
 * `IN9` (partly paid) and `INE` with security type `01` are shares; `INE` type `07` (a
 * debenture) and a government issuer (`IN0`–`IN8`) are bonds.
 */
export function classifyIsin(
  isin: string,
  hint: HoldingKind | null,
): HoldingKind {
  if (isin.startsWith("INF")) return "mutualFund";
  const type = isin.slice(7, 9);
  if (isin.startsWith("IN9") || (isin.startsWith("INE") && type === "01"))
    return "equity";
  if (/^IN[0-8]/.test(isin) || (isin.startsWith("INE") && type === "07"))
    return "bond";
  return hint ?? "other";
}

const NUMBER = /^(?:-?[\d,]*\d(?:\.\d+)?|\([\d,]*\d(?:\.\d+)?\))$/;
/** A column left blank: `-`, `N.A.`, `NIL`. */
const BLANK = /^(?:-|–|N\.?A\.?|NIL)$/i;
/** A folio number: letters and digits with a digit, maybe `/ 12`; never `,` or `.`. */
const FOLIO = /^[A-Z0-9]*\d[A-Z0-9]*(?:\s*\/\s*[A-Z0-9]+)?$/i;

export type Row = {
  isin: string;
  /** Text cells in reading order, the ISIN taken out. */
  texts: { x: number; text: string }[];
  /** Number cells in reading order, as printed. */
  figures: string[];
  folio: string | null;
};

/**
 * A line holding an ISIN, split into text and number cells. With `folio`, the first
 * folio-shaped cell before any number is the folio, so a bare-digit folio isn't a figure.
 */
export function readRow(line: PdfLine, folio: boolean): Row | null {
  const isin = isinIn(
    line.cells
      .map((c) => (typeof c?.text === "string" ? c.text : ""))
      .join(" "),
  );
  if (!isin) return null;
  const row: Row = { isin, texts: [], figures: [], folio: null };
  for (const cell of line.cells) {
    if (typeof cell?.text !== "string") continue;
    const text = cell.text.replace(isin, " ").replace(/\s+/g, " ").trim();
    if (!text || BLANK.test(text)) continue;
    if (
      folio &&
      row.folio === null &&
      !row.figures.length &&
      FOLIO.test(text)
    ) {
      row.folio = text.replace(/\s+/g, "");
      continue;
    }
    const tokens = text.split(" ");
    if (tokens.every((t) => NUMBER.test(t) || BLANK.test(t)))
      row.figures.push(...tokens.filter((t) => NUMBER.test(t)));
    else row.texts.push({ x: cell.x, text });
  }
  return row;
}

/** Whether a line has no number cell: a wrapped name or a heading, never a row. */
export function textOnly(line: PdfLine): boolean {
  return line.cells.every(
    (c) => typeof c?.text !== "string" || !NUMBER.test(c.text.trim()),
  );
}

/** Every number token on a line read as paise; unreadable ones are left out. */
export function amountsIn(text: string): Paise[] {
  return text
    .split(" ")
    .map((t) => (NUMBER.test(t) ? rupees(t) : null))
    .filter((p): p is Paise => p !== null);
}

/** An unsigned decimal, grouping removed, ≤ 8 decimals. */
function plain(raw: string): string | null {
  const s = ungroup(raw);
  return s !== null && QUANTITY.test(s) ? s : null;
}

function rupees(raw: string): Paise | null {
  return /^[\d,.]+$/.test(raw) ? parseRupees(raw) : null;
}

export type Picked = { quantity: string; price?: string; value: Paise };

const RUPEE = BigInt(10) ** BigInt(16);
const PAISE_SCALE = BigInt(10) ** BigInt(14);

/** quantity × price within ₹1 or 0.05% of the value, whichever is larger. */
function agrees(q: string, p: string, value: Paise): boolean {
  const product = toUnits(q) * toUnits(p);
  const v = BigInt(value) * PAISE_SCALE;
  const diff = product > v ? product - v : v - product;
  const tolerance = v / BigInt(2000) > RUPEE ? v / BigInt(2000) : RUPEE;
  return diff <= tolerance;
}

/**
 * Which figures are quantity, price and value: the rightmost value with a price before it
 * and the nearest quantity before that whose product agrees (so a face value, a free
 * balance or a total cost is passed over). Two figures and no match read as quantity and
 * value. Null when nothing agrees.
 */
export function pickFigures(figures: readonly string[]): Picked | null {
  for (let v = figures.length - 1; v >= 2; v--) {
    const value = rupees(figures[v]);
    if (value === null) continue;
    for (let p = v - 1; p >= 1; p--) {
      const price = plain(figures[p]);
      if (price === null) continue;
      for (let q = p - 1; q >= 0; q--) {
        const quantity = plain(figures[q]);
        if (quantity !== null && agrees(quantity, price, value))
          return { quantity, price, value };
      }
    }
  }
  if (figures.length === 2) {
    const quantity = plain(figures[0]);
    const value = rupees(figures[1]);
    if (quantity !== null && value !== null) return { quantity, value };
  }
  return null;
}
