/**
 * Reads an .xlsx workbook on-device into plain string grids (ADR-0083). Values stay as the
 * text the file stores: numbers as their literal digits, booleans as TRUE/FALSE, formulas
 * as their cached result. Callers convert (money to paise, serials via `excelSerialToIso`).
 * Styles, formats, merged cells and charts are ignored; cells with no value are blank.
 */
import { tokens, XmlError } from "./xml";
import { readZip, ZIP_CAPS, type ZipCaps } from "./zip";

export class XlsxError extends Error {
  override name = "XlsxError";
}

export interface Sheet {
  name: string;
  /** Row-major grid, rectangular, `""` for blank cells. Row 1 is `rows[0]`. */
  rows: string[][];
}

export interface Workbook {
  sheets: Sheet[];
  /** The workbook counts dates from 1904 (old Mac Excel), not 1900. */
  date1904: boolean;
}

/** Most cells one sheet's grid may span (rows × columns), padding included. */
export const MAX_SHEET_CELLS = 2_000_000;
const MAX_ROW = 1_048_576;
const MAX_COL = 16_384;

/** Parses the workbook. Throws `XlsxError` (or `ZipError` for the container). */
export async function readXlsx(
  bytes: Uint8Array,
  caps: ZipCaps = ZIP_CAPS,
): Promise<Workbook> {
  const parts = await readZip(bytes, caps);
  const text = (path: string) => {
    const b = parts.get(path);
    return b && new TextDecoder("utf-8").decode(b);
  };
  const book = text("xl/workbook.xml");
  if (book === undefined)
    throw new XlsxError("not an Excel workbook (xl/workbook.xml is missing)");
  const rels = guard(() =>
    relationships(text("xl/_rels/workbook.xml.rels") ?? ""),
  );
  const shared = guard(() => sharedStrings(text("xl/sharedStrings.xml") ?? ""));
  const { entries, date1904 } = guard(() => workbook(book));
  const sheets = entries.map(({ name, rid }) => {
    const target = rels.get(rid);
    const xml = target === undefined ? undefined : text(target);
    if (xml === undefined) throw new XlsxError(`sheet "${name}" is missing`);
    return { name, rows: guard(() => grid(xml, shared, name)) };
  });
  return { sheets, date1904 };
}

/** Wraps XML failures as `XlsxError`, so callers see one error type per layer. */
function guard<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof XmlError)
      throw new XlsxError(`malformed workbook: ${e.message}`);
    throw e;
  }
}

function workbook(xml: string) {
  const entries: { name: string; rid: string }[] = [];
  let date1904 = false;
  for (const t of tokens(xml)) {
    if (t.kind !== "open") continue;
    if (t.name === "workbookPr")
      date1904 = t.attrs.date1904 === "1" || t.attrs.date1904 === "true";
    if (t.name === "sheet") {
      if (!t.attrs.name || !t.attrs.id)
        throw new XlsxError("bad sheet entry in workbook");
      entries.push({ name: t.attrs.name, rid: t.attrs.id });
    }
  }
  if (entries.length === 0) throw new XlsxError("workbook has no sheets");
  return { entries, date1904 };
}

/** Relationship id → zip path, resolved against `xl/`. */
function relationships(xml: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!xml) return out;
  for (const t of tokens(xml))
    if (
      t.kind === "open" &&
      t.name === "Relationship" &&
      t.attrs.Id &&
      t.attrs.Target
    )
      out.set(t.attrs.Id, resolve(t.attrs.Target));
  return out;
}

function resolve(target: string): string {
  const parts = target.startsWith("/") ? [] : ["xl"];
  for (const seg of target.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

/** The shared-string table: each `<si>`'s text runs joined, phonetic runs left out. */
function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  if (!xml) return out;
  let cur: string[] = [];
  let inT = false;
  let phonetic = 0;
  for (const t of tokens(xml)) {
    if (t.kind === "open" && !t.empty) {
      if (t.name === "si") cur = [];
      else if (t.name === "rPh") phonetic++;
      else if (t.name === "t") inT = true;
    } else if (t.kind === "open" && t.name === "si") out.push("");
    else if (t.kind === "close") {
      if (t.name === "si") out.push(cur.join(""));
      else if (t.name === "rPh") phonetic--;
      else if (t.name === "t") inT = false;
    } else if (t.kind === "text" && inT && phonetic === 0) cur.push(t.text);
  }
  return out;
}

/** "AB12" → [row 11, col 27] (zero-based). */
export function cellRef(ref: string): [number, number] {
  const m = /^([A-Z]{1,3})([0-9]{1,7})$/.exec(ref);
  if (!m) throw new XlsxError(`bad cell reference ${ref}`);
  let col = 0;
  for (const ch of m[1]) col = col * 26 + ch.charCodeAt(0) - 64;
  const row = Number(m[2]);
  if (row < 1 || row > MAX_ROW || col > MAX_COL)
    throw new XlsxError(`cell reference ${ref} is out of range`);
  return [row - 1, col - 1];
}

function grid(xml: string, shared: string[], sheet: string): string[][] {
  const cells: [number, number, string][] = [];
  let row = -1;
  let col = -1;
  let type = "";
  let value: string[] | null = null;
  let inValue = false;
  let width = 0;
  for (const t of tokens(xml)) {
    if (t.kind === "open") {
      if (t.name === "row") {
        row = t.attrs.r ? Number(t.attrs.r) - 1 : row + 1;
        if (!Number.isInteger(row) || row < 0 || row >= MAX_ROW)
          throw new XlsxError(`bad row number in sheet "${sheet}"`);
        col = -1;
      } else if (t.name === "c") {
        if (t.attrs.r) {
          const [r, c] = cellRef(t.attrs.r);
          if (r !== row)
            throw new XlsxError(`cell ${t.attrs.r} is outside its row`);
          col = c;
        } else col++;
        type = t.attrs.t ?? "n";
        value = t.empty ? null : [];
      } else if ((t.name === "v" || t.name === "t") && !t.empty) inValue = true;
    } else if (t.kind === "text" && inValue && value) value.push(t.text);
    else if (t.kind === "close") {
      if (t.name === "v" || t.name === "t") inValue = false;
      else if (t.name === "c" && value) {
        const text = cellText(value.join(""), type, shared);
        if (text !== "") {
          cells.push([row, col, text]);
          width = Math.max(width, col + 1);
        }
        value = null;
      }
    }
  }
  const height = cells.reduce((h, [r]) => Math.max(h, r + 1), 0);
  if (height * width > MAX_SHEET_CELLS)
    throw new XlsxError(`sheet "${sheet}" is too large`);
  const rows = Array.from({ length: height }, () =>
    new Array<string>(width).fill(""),
  );
  for (const [r, c, text] of cells) rows[r][c] = text;
  return rows;
}

function cellText(raw: string, type: string, shared: string[]): string {
  if (raw === "") return "";
  switch (type) {
    case "s": {
      const i = Number(raw);
      if (!Number.isInteger(i) || i < 0 || i >= shared.length)
        throw new XlsxError(`shared string ${raw} does not exist`);
      return shared[i];
    }
    case "b":
      return raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : raw;
    default: // n, str, inlineStr, e, d: the stored text as is
      return raw;
  }
}

const DAY_MS = 86_400_000;
const LAST_SERIAL = 2_958_465; // 9999-12-31

/**
 * An Excel date serial (the whole-day part) → `YYYY-MM-DD`. The 1900 system keeps Lotus
 * 1-2-3's bug: serial 60 is 1900-02-29, a day that never existed, so it returns `null`, as
 * it does for anything that isn't a date (blank, non-numeric, ≤ 0, past 9999-12-31).
 */
export function excelSerialToIso(
  serial: number | string,
  date1904 = false,
): string | null {
  const n =
    typeof serial === "number" ? serial : Number(serial.trim() || Number.NaN);
  if (!Number.isFinite(n)) return null;
  const day = Math.floor(n);
  if (
    date1904
      ? day < 0 || day > LAST_SERIAL - 1462
      : day < 1 || day > LAST_SERIAL
  )
    return null;
  if (!date1904 && day === 60) return null;
  const base = date1904
    ? Date.UTC(1904, 0, 1)
    : Date.UTC(1899, 11, day < 60 ? 31 : 30);
  return new Date(base + day * DAY_MS).toISOString().slice(0, 10);
}
