/**
 * Reads one spreadsheet cell's text (as `readXlsx` returns it) into a value, by string
 * arithmetic (ADR-0088). A number cell holds the shortest text of a binary double, so a
 * typed ₹1,234.50 arrives as "1234.5", a large one as "1.5E+7", and a formula's result can
 * carry float noise ("0.30000000000000004"): it is rounded half-up to the places the field
 * keeps, never through a float.
 */
import { excelSerialToIso } from "../xlsx";

const ONE = BigInt(1);
const TEN = BigInt(10);

/**
 * A decimal cell → plain decimal text with at most `places` decimals (rounded half-up,
 * trailing zeros dropped), a leading `-` when negative, or `null` if it isn't a number.
 * `₹`, commas and spaces are ignored (text cells typed as "₹ 12,34,567").
 */
export function decimalCell(raw: string, places: number): string | null {
  const s = raw.replace(/[₹,\s]/g, "");
  const m = /^([-+]?)(\d*)(?:\.(\d*))?(?:[eE]([-+]?\d{1,3}))?$/.exec(s);
  if (!m) return null;
  const [, sign, whole = "", frac = "", exp = "0"] = m;
  let digits = whole + frac;
  if (!digits) return null;
  let point = whole.length + Number(exp);
  if (point > 40 || point < -40) return null;
  if (point < 0) {
    digits = "0".repeat(-point) + digits;
    point = 0;
  }
  digits = digits.padEnd(point, "0");
  const kept = digits.slice(0, point + places).padEnd(point + places, "0");
  const roundUp = (digits[point + places] ?? "0") >= "5";
  const scaled = BigInt(kept || "0") + (roundUp ? ONE : BigInt(0));
  const intPart = scaled / TEN ** BigInt(places);
  const fracPart = (scaled % TEN ** BigInt(places))
    .toString()
    .padStart(places, "0")
    .replace(/0+$/, "");
  const text = fracPart ? `${intPart}.${fracPart}` : `${intPart}`;
  return sign === "-" && /[1-9]/.test(text) ? `-${text}` : text;
}

const DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

/** A real calendar date `YYYY-MM-DD`, or `null`. */
function realDate(y: string, m: string, d: string): string | null {
  const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(iso)
    ? iso
    : null;
}

/**
 * A date cell → `YYYY-MM-DD`, or `null`. Accepts an Excel serial (a date-formatted cell),
 * ISO text, or day-first text (`31/03/2026`, the Indian order; never month-first).
 */
export function dateCell(raw: string, date1904 = false): string | null {
  const s = raw.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return excelSerialToIso(s, date1904);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return realDate(iso[1], iso[2], iso[3]);
  const dmy = DMY.exec(s);
  return dmy ? realDate(dmy[3], dmy[2], dmy[1]) : null;
}
