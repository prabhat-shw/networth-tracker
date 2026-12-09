/**
 * Reads a CSV statement on-device into a plain string grid (ADR-0101), like `readXlsx`, so
 * CSV and XLSX statements share the header presets (`domain/import/mapping.ts`). Strict
 * RFC-4180: quoted fields, `""` escapes, newlines inside quotes, CRLF/LF/CR line ends. A
 * UTF-8 BOM is dropped and the delimiter (`,` `;` or tab) is sniffed. Errors name the shape
 * of the problem (line, column count, cap) and never echo the file's content.
 */

export type CsvErrorCode =
  | "too-large"
  | "too-many-rows"
  | "too-many-columns"
  | "not-utf8"
  | "unterminated-quote"
  | "stray-quote";

export class CsvError extends Error {
  override name = "CsvError";
  constructor(
    readonly code: CsvErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface CsvCaps {
  /** Input size in bytes (UTF-8). */
  maxBytes: number;
  maxRows: number;
  maxColumns: number;
}

export const CSV_CAPS: CsvCaps = {
  maxBytes: 20 * 1024 * 1024,
  maxRows: 100_000,
  maxColumns: 200,
};

export type Delimiter = "," | ";" | "\t";
const DELIMITERS: readonly Delimiter[] = [",", ";", "\t"];

export interface Csv {
  /** Row-major grid, rectangular, `""` for blank cells. Line 1 is `rows[0]`. */
  rows: string[][];
  delimiter: Delimiter;
}

const QUOTE = 34;
const LF = 10;
const CR = 13;

/** Parses the text (or UTF-8 bytes). Throws `CsvError`. */
export function readCsv(
  input: string | Uint8Array,
  options: { caps?: CsvCaps; delimiter?: Delimiter } = {},
): Csv {
  const caps = options.caps ?? CSV_CAPS;
  const text = decode(input, caps.maxBytes);
  const delimiter = options.delimiter ?? sniffDelimiter(text);
  const rows = parse(text, delimiter.charCodeAt(0), caps);
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  for (const r of rows) while (r.length < width) r.push("");
  return { rows, delimiter };
}

function decode(input: string | Uint8Array, maxBytes: number): string {
  const tooLarge = () =>
    new CsvError("too-large", `file is larger than ${mib(maxBytes)}`);
  if (typeof input !== "string") {
    if (input.byteLength > maxBytes) throw tooLarge();
    try {
      // `fatal` refuses non-UTF-8 bytes; the decoder drops a leading BOM itself.
      return new TextDecoder("utf-8", { fatal: true }).decode(input);
    } catch {
      throw new CsvError("not-utf8", "file is not UTF-8 text");
    }
  }
  // A UTF-16 unit is at most 3 UTF-8 bytes, so only measure when it could be over.
  if (
    input.length > maxBytes ||
    (input.length * 3 > maxBytes &&
      new TextEncoder().encode(input).byteLength > maxBytes)
  )
    throw tooLarge();
  return input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
}

function mib(bytes: number): string {
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MiB`;
}

/**
 * The delimiter that appears most, outside quotes, on the first non-empty line that has
 * any of them (a bank's preamble line often has none). `,` on a tie or when none appears.
 */
export function sniffDelimiter(text: string): Delimiter {
  const counts = new Map<string, number>();
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) {
      if (counts.size > 0) break;
    } else if (!quoted && DELIMITERS.includes(c as Delimiter))
      counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let best: Delimiter = ",";
  for (const d of DELIMITERS)
    if ((counts.get(d) ?? 0) > (counts.get(best) ?? 0)) best = d;
  return best;
}

function parse(text: string, delim: number, caps: CsvCaps): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  /** Blank lines seen but not yet kept: kept only if a non-blank row follows. */
  let blanks = 0;
  let line = 1;
  let i = 0;
  const n = text.length;

  const pushField = (value: string) => {
    if (row.length >= caps.maxColumns)
      throw new CsvError(
        "too-many-columns",
        `line ${line} has more than ${caps.maxColumns} columns`,
      );
    row.push(value);
  };
  const endRow = () => {
    if (row.length === 1 && row[0] === "") blanks++;
    else {
      if (rows.length + blanks >= caps.maxRows)
        throw new CsvError(
          "too-many-rows",
          `file has more than ${caps.maxRows} rows`,
        );
      for (; blanks > 0; blanks--) rows.push([""]);
      rows.push(row);
    }
    row = [];
  };
  /** Steps over a line end at `i` (CRLF, LF or CR); false if there is none. */
  const lineEnd = () => {
    const c = text.charCodeAt(i);
    if (c === CR) i += text.charCodeAt(i + 1) === LF ? 2 : 1;
    else if (c === LF) i += 1;
    else return false;
    line++;
    return true;
  };

  if (n === 0) return rows;
  for (;;) {
    // One field starts at `i`.
    if (text.charCodeAt(i) === QUOTE) {
      const start = line;
      let value = "";
      let from = ++i;
      for (;;) {
        const q = text.indexOf('"', from);
        if (q < 0)
          throw new CsvError(
            "unterminated-quote",
            `quoted field opened on line ${start} never closes`,
          );
        value += text.slice(i, q);
        line += countLineEnds(text, i, q);
        if (text.charCodeAt(q + 1) === QUOTE) {
          value += '"';
          i = from = q + 2;
          continue;
        }
        i = q + 1;
        break;
      }
      pushField(value);
      const c = text.charCodeAt(i);
      if (i < n && c !== delim && c !== CR && c !== LF)
        throw new CsvError(
          "stray-quote",
          `line ${line} has text after a closing quote`,
        );
    } else {
      let j = i;
      while (j < n) {
        const c = text.charCodeAt(j);
        if (c === delim || c === CR || c === LF) break;
        if (c === QUOTE)
          throw new CsvError(
            "stray-quote",
            `line ${line} has a quote inside an unquoted field`,
          );
        j++;
      }
      pushField(text.slice(i, j));
      i = j;
    }
    if (i >= n) {
      endRow();
      return rows;
    }
    if (text.charCodeAt(i) === delim) {
      i++;
      if (i >= n) {
        pushField("");
        endRow();
        return rows;
      }
      continue;
    }
    lineEnd();
    endRow();
    if (i >= n) return rows;
  }
}

function countLineEnds(text: string, from: number, to: number): number {
  let count = 0;
  for (let k = from; k < to; k++) {
    const c = text.charCodeAt(k);
    if (c === LF || (c === CR && text.charCodeAt(k + 1) !== LF)) count++;
  }
  return count;
}
