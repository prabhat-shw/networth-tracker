/**
 * Broker holdings exports → import rows (#264, ADR-0109). A mapped Zerodha or Groww holdings
 * table (ADR-0108) gives one `stock` draft per row, or a `mutualFund` for a fund ISIN
 * (`INF…`). The instrument comes from the universes' `isins`, else Zerodha's symbol as an NSE
 * code, else the ISIN itself. Owned 100% by the importer (`Me`): exports name no investor.
 * Pure: the universes are passed in, nothing is fetched.
 */
import type { ColumnMapping } from "@/domain/import/column-mapping";
import type { ImportDraft } from "@/domain/import/resolve";
import type { ImportRow } from "@/domain/import/review";
import { parseAmount } from "@/domain/import/statement-cells";
import { ungroup } from "@/domain/money";
import { isPrice, marketValue } from "@/domain/prices/price";
import type { Universes } from "@/domain/prices/universe";
import { FULL_BPS } from "@/domain/records/common";
import { formatUnits, readQuantity, toUnits } from "@/domain/units";
import { instrumentOf, planOf } from "../cas/drafts";

export const NAME_MAX = 80;
const ISIN = /^IN[A-Z0-9]{9}\d$/;
const SYMBOL = /^[A-Z0-9][A-Z0-9&._-]{0,31}$/;

export const ME: ImportDraft["owners"] = [{ name: "Me", shareBps: FULL_BPS }];

/** A mapped field's text in one row; `""` when unmapped or blank. */
export const cellOf =
  (mapping: ColumnMapping) =>
  (row: readonly string[], field: string): string => {
    const col = mapping.columns[field];
    return col === undefined ? "" : (row[col] ?? "").trim();
  };

/** A price cell ("1,234.50", "₹ 99") → a decimal price string, or null. */
export function priceOf(raw: string): string | null {
  const s = ungroup(raw.replace(/^(?:₹|rs\.?|inr)\s*/i, ""));
  return s && isPrice(s) ? s : null;
}

/** A unit count → the stored quantity string (no trailing zeros), or null. */
export function quantityOf(raw: string): string | null {
  const q = readQuantity(raw);
  return q === null ? null : formatUnits(toUnits(q));
}

export const unmapped = (row: number, reason: string): ImportRow => ({
  row,
  status: "unmapped",
  reasons: [reason],
});

/** A share or a fund, and where its price comes from. */
export function holdingOf(
  isin: string,
  symbol: string,
  universes: Universes,
): {
  kind: "stock" | "mutualFund";
  instrument: { source: "amfi" | "nse" | "bse"; code: string };
} {
  const id = isin.toUpperCase();
  const known = ISIN.test(id);
  if (known && id.startsWith("INF"))
    return {
      kind: "mutualFund",
      instrument: instrumentOf(id, universes, ["amfi", "nse", "bse"]),
    };
  if (known) {
    const hit = instrumentOf(id, universes, ["nse", "bse"]);
    if (hit.code !== id || !SYMBOL.test(symbol.toUpperCase()))
      return { kind: "stock", instrument: hit };
  }
  return {
    kind: "stock",
    instrument: { source: "nse", code: symbol.toUpperCase() },
  };
}

/** The draft fields for a holding: a fund needs its plan (from its name). */
export function heldFields(
  held: ReturnType<typeof holdingOf>,
  name: string,
  quantity: string,
): Pick<ImportDraft, "fields" | "defaulted"> {
  if (held.kind === "stock")
    return { fields: { quantity, instrument: held.instrument }, defaulted: [] };
  const { plan, named } = planOf(name);
  return {
    fields: { quantity, instrument: held.instrument, plan },
    defaulted: named ? [] : ["plan"],
  };
}

/**
 * One row per holding under the header, numbered by its line in the file. The value is the
 * export's current value, else quantity × its last/closing price.
 */
export function holdingsRows(
  rows: readonly (readonly string[])[],
  mapping: ColumnMapping,
  universes: Universes,
  today: string,
): ImportRow[] {
  const cell = cellOf(mapping);
  const out: ImportRow[] = [];
  for (let r = mapping.headerRow + 1; r < rows.length; r++) {
    const line = rows[r];
    if (!line.some((c) => c.trim())) continue;
    const at = r + 1;
    const symbol = cell(line, "symbol");
    const isin = cell(line, "isin");
    const name = cell(line, "name") || symbol;
    if (!name && !isin) {
      out.push(unmapped(at, "The row has no symbol, name or ISIN."));
      continue;
    }
    if (!symbol && !ISIN.test(isin.toUpperCase())) {
      out.push(unmapped(at, "The row has no symbol or valid ISIN."));
      continue;
    }
    const quantity = quantityOf(cell(line, "quantity"));
    if (quantity === null) {
      out.push(unmapped(at, "The quantity is unreadable."));
      continue;
    }
    if (quantity === "0") {
      out.push({ row: at, status: "skipped", reasons: ["No units held."] });
      continue;
    }
    const value = rowValue(cell(line, "currentValue"), quantity, [
      cell(line, "lastPrice"),
      cell(line, "closingPrice"),
    ]);
    if (value === null) {
      out.push(unmapped(at, "The row has no current value or price."));
      continue;
    }
    const held = holdingOf(isin, symbol, universes);
    out.push({
      row: at,
      status: "draft",
      draft: {
        type: "asset",
        kind: held.kind,
        name: name.slice(0, NAME_MAX),
        value,
        asOf: today,
        owners: ME,
        ...heldFields(held, name, quantity),
        missing: [],
      },
    });
  }
  return out;
}

function rowValue(
  current: string,
  quantity: string,
  prices: string[],
): number | null {
  const v = current ? parseAmount(current) : undefined;
  if (typeof v === "number" && v >= 0) return v;
  for (const raw of prices) {
    const price = priceOf(raw);
    if (price === null) continue;
    try {
      return marketValue(quantity, price);
    } catch {
      return null;
    }
  }
  return null;
}
