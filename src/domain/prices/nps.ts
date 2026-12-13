/**
 * The NPS CRA's daily NAV file → the `nps` universe (#297, ADR-0116). Pure: the server
 * downloads `NAV_File_DDMMYYYY.zip`, the same public file for everyone, and hands the text
 * of its one CSV here with the day it asked for.
 *
 * Rows carry the NAV date, the pension fund (id, name), the scheme id (`SM001001`), the
 * scheme name and the NAV. Columns are found by header name when there is a header row, else
 * by position. The date's format isn't documented, so a row counts only when its date reads
 * as the day asked for, in any common layout (DD/MM, MM/DD, ISO, `11-Dec-2026`): a file for
 * another day, or a layout we can't read, prices nothing and fails the ingest loudly.
 */
import { isPrice } from "./price";
import { type FeedResult, normaliseCode } from "./universe";

/** NPS scheme ids: two letters and six digits (`SM001001`). */
const SCHEME = /^[A-Z]{2}\d{6}$/;
const MAX_NAME = 200;

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/** One CSV line into cells, honouring double quotes. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const pad = (s: string) => s.padStart(2, "0");

/** Every ISO date `s` could mean: DD/MM/YYYY and MM/DD/YYYY (also `-`), ISO, DD-Mon-YYYY. */
export function readings(s: string): string[] {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return [s];
  const named = /^(\d{1,2})[-/ ]([A-Za-z]{3})[-/ ](\d{4})$/.exec(s);
  if (named) {
    const m = MONTHS.indexOf(named[2].toLowerCase());
    return m < 0 ? [] : [`${named[3]}-${pad(String(m + 1))}-${pad(named[1])}`];
  }
  const num = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (!num) return [];
  const [, a, b, y] = num;
  return [`${y}-${pad(b)}-${pad(a)}`, `${y}-${pad(a)}-${pad(b)}`];
}

type Columns = { date: number; code: number; name: number; nav: number };

/** Positional layout when there's no header: date, PFM id, PFM name, scheme id, name, NAV. */
const POSITIONAL: Columns = { date: 0, code: 3, name: 4, nav: 5 };

function headerOf(row: readonly string[]): Columns | undefined {
  const at = (re: RegExp) => row.findIndex((c) => re.test(c));
  const code = at(/scheme\s*(id|code)/i);
  if (code < 0) return undefined;
  const cols = {
    date: at(/date/i),
    code,
    name: at(/scheme\s*name/i),
    nav: row.findIndex((c) => /^nav$|net\s*asset\s*value|^nav\s*\(/i.test(c)),
  };
  return Object.values(cols).every((i) => i >= 0) ? cols : undefined;
}

/**
 * Parses the file for `date`. Throws `RangeError` when no row prices that day. Bad rows
 * (unknown id, NAV or date, a repeated id) are skipped and counted, never fatal.
 */
export function parseNps(
  text: string,
  date: string,
  fetchedAt: string,
): FeedResult {
  const rows = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map(cells);
  let cols = POSITIONAL;
  const header = rows.length ? headerOf(rows[0]) : undefined;
  if (header) {
    cols = header;
    rows.shift();
  }
  const prices: Record<string, string> = {};
  const names: Record<string, string> = {};
  let skipped = 0;
  for (const row of rows) {
    const code = normaliseCode(row[cols.code] ?? "");
    const nav = row[cols.nav] ?? "";
    const name = (row[cols.name] ?? "").replace(/\s+/g, " ");
    if (
      !SCHEME.test(code) ||
      !isPrice(nav) ||
      !readings(row[cols.date] ?? "").includes(date) ||
      Object.hasOwn(prices, code)
    ) {
      skipped++;
      continue;
    }
    prices[code] = nav;
    if (name) names[code] = name.slice(0, MAX_NAME);
  }
  if (!Object.keys(prices).length)
    throw new RangeError(`no NPS NAVs for ${date}`);
  return {
    universe: {
      kind: "nps",
      date,
      fetchedAt,
      source: "NPS CRA NAV file",
      currency: "INR",
      prices,
      names,
    },
    skipped,
  };
}
