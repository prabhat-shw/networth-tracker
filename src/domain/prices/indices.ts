/**
 * NSE's daily all-indices close file → the `index` universe (ADR-0079, #214). Pure: the server
 * downloads `ind_close_all_DDMMYYYY.csv`, the same public file for everyone, and hands the
 * text here. Each index's closing value is its price; the code is its name, upper-cased.
 *
 * The file carries price indices, not total-return indices: the official Nifty 50 TRI can't
 * be fetched as an automated feed (re-verified 2026-12-05), so the benchmark is the price
 * index, and the app says it leaves dividends out.
 */
import { isPrice } from "./price";
import { type FeedResult, normaliseCode, settleDates } from "./universe";

/** The benchmark's code in the `index` universe. */
export const NIFTY_50 = "NIFTY 50";
/** Universe codes stop at 32 characters; a longer index name is skipped. */
const MAX_CODE = 32;

const HEADER = ["Index Name", "Index Date", "Closing Index Value"] as const;
const DMY = /^(\d{2})-(\d{2})-(\d{4})$/;

/** Parses the file's text. Throws `RangeError` when it isn't that file or lists nothing. */
export function parseIndexClose(text: string, fetchedAt: string): FeedResult {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const head = (lines.shift() ?? "").split(",").map((c) => c.trim());
  const col = HEADER.map((h) => head.indexOf(h));
  if (col.some((i) => i < 0)) throw new RangeError("not an NSE index file");
  const [nameAt, dateAt, closeAt] = col;

  const prices: Record<string, string> = {};
  const perCode: Record<string, string> = {};
  let skipped = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const cells = line.split(",").map((c) => c.trim());
    const code = normaliseCode(cells[nameAt] ?? "").replace(/\s+/g, " ");
    const date = DMY.exec(cells[dateAt] ?? "");
    const close = cells[closeAt] ?? "";
    if (
      !code ||
      code.length > MAX_CODE ||
      !date ||
      !isPrice(close) ||
      Object.hasOwn(prices, code)
    ) {
      skipped++;
      continue;
    }
    prices[code] = close;
    perCode[code] = `${date[3]}-${date[2]}-${date[1]}`;
  }
  const settled = settleDates(perCode);
  if (!settled) throw new RangeError("no index closes");
  return {
    universe: {
      kind: "index",
      date: settled.date,
      fetchedAt,
      source: "NSE indices close",
      currency: "INR",
      prices,
      ...(Object.keys(settled.dates).length ? { dates: settled.dates } : {}),
    },
    skipped,
  };
}
