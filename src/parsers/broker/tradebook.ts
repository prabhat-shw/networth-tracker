/**
 * A broker tradebook → import rows with history (#264, ADR-0109). Trades are grouped by ISIN
 * (else symbol); each group is replayed by `replayHistory` (ADR-0103) as if the tradebook ran
 * from the first trade, so its lots are FIFO and every trade is an `in`/`out` leg. The row's
 * quantity is the net units, its value the net units at the last trade's price, dated that
 * day: a newer record (a holdings import) is not rewritten, and only new legs are added.
 * One unreadable trade makes its instrument's row unmapped: a missing trade means wrong lots.
 */
import type { ColumnMapping } from "@/domain/import/column-mapping";
import { type Movement, replayHistory } from "@/domain/import/history";
import type { ImportRow } from "@/domain/import/review";
import { parseDate } from "@/domain/import/statement-cells";
import { marketValue } from "@/domain/prices/price";
import type { Universes } from "@/domain/prices/universe";
import { formatUnits, toUnits } from "@/domain/units";
import {
  cellOf,
  heldFields,
  holdingOf,
  ME,
  NAME_MAX,
  priceOf,
  quantityOf,
  unmapped,
} from "./holdings";

interface Group {
  row: number;
  symbol: string;
  isin: string;
  movements: Movement[];
  problem?: string;
  net: bigint;
  last?: { date: string; price: string };
}

function sideOf(raw: string): "buy" | "sell" | null {
  const s = raw.trim().toLowerCase();
  if (s === "buy" || s === "b") return "buy";
  if (s === "sell" || s === "s") return "sell";
  return null;
}

/** Groups trades in file order; problems are kept per group with the file's line. */
function groupTrades(
  rows: readonly (readonly string[])[],
  mapping: ColumnMapping,
): Group[] {
  const cell = cellOf(mapping);
  const format = mapping.dateFormat ?? "YYYY-MM-DD";
  const groups = new Map<string, Group>();
  for (let r = mapping.headerRow + 1; r < rows.length; r++) {
    const line = rows[r];
    if (!line.some((c) => c.trim())) continue;
    const symbol = cell(line, "symbol").toUpperCase();
    const isin = cell(line, "isin").toUpperCase();
    const key = isin || symbol;
    if (!key) continue;
    let g = groups.get(key);
    if (!g) {
      g = { row: r + 1, symbol, isin, movements: [], net: BigInt(0) };
      groups.set(key, g);
    }
    if (g.problem) continue;
    const date = parseDate(cell(line, "tradeDate"), format);
    const side = sideOf(cell(line, "tradeType"));
    const units = quantityOf(cell(line, "quantity"));
    const price = priceOf(cell(line, "price"));
    if (!date || !side || !units || !price) {
      g.problem = `Line ${r + 1} has an unreadable ${!date ? "date" : !side ? "buy or sell" : !units ? "quantity" : "price"}.`;
      continue;
    }
    let amount: number;
    try {
      amount = marketValue(units, price);
    } catch {
      g.problem = `Line ${r + 1}'s amount is too large.`;
      continue;
    }
    g.movements.push({
      date,
      type: side,
      units,
      amount,
      description: `${side === "buy" ? "Bought" : "Sold"} ${units} at ₹${price}`,
    });
    g.net += side === "buy" ? toUnits(units) : -toUnits(units);
    if (!g.last || date >= g.last.date) g.last = { date, price };
  }
  return [...groups.values()];
}

/** One row per instrument traded, numbered by its first trade's line. */
export function tradebookRows(
  rows: readonly (readonly string[])[],
  mapping: ColumnMapping,
  universes: Universes,
): ImportRow[] {
  return groupTrades(rows, mapping).map((g): ImportRow => {
    if (g.problem) return unmapped(g.row, g.problem);
    if (!g.last || g.net <= BigInt(0))
      return {
        row: g.row,
        status: "skipped",
        reasons: ["No units held at the tradebook's end."],
      };
    const quantity = formatUnits(g.net);
    const history = replayHistory({
      movements: g.movements,
      closingUnits: quantity,
      openingUnits: "0",
    });
    const held = holdingOf(g.isin, g.symbol, universes);
    const name = (g.symbol || g.isin).slice(0, NAME_MAX);
    const { fields, defaulted } = heldFields(held, name, quantity);
    return {
      row: g.row,
      status: "draft",
      draft: {
        type: "asset",
        kind: held.kind,
        name,
        value: marketValue(quantity, g.last.price),
        asOf: g.last.date,
        owners: ME,
        fields: { ...fields, ...(history.lots ? { lots: history.lots } : {}) },
        defaulted,
        missing: [],
        history,
      },
    };
  });
}
