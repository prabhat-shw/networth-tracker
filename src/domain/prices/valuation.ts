/**
 * Valuation on read (ADR-0064 §2, #169). Pure and integer-only. A priced holding is worth
 * `quantity × price × fx` from the device's universes. The figure is derived on every read
 * and never written back. When no price matches, the stored `value` is used instead and
 * labelled "manual value".
 */
import { accrue, type Leg } from "../estimates/accrual";
import { istDate } from "../estimates/calendar";
import { depreciate } from "../estimates/depreciation";
import { chitWon } from "../estimates/lending";
import { rsuSplit } from "../estimates/vesting";
import type { Paise } from "../money";
import {
  assetItem,
  type BalanceItem,
  liabilityItem,
  netWorthValue,
} from "../networth";
import type { AssetData } from "../records/asset";
import type { LiabilityData } from "../records/liability";
import { formatUnits } from "../units";
import { INR, isPrice, marketValue, toPriceUnits } from "./price";
import { fxRate, lookup, type Universe, type Universes } from "./universe";

/** A price is stale once its file was fetched over 36 h ago (UX.md §2.3). */
export const STALE_AFTER_MS = 36 * 3_600_000;

export type Valuation =
  | {
      source: "market";
      value: Paise;
      /** The trading day of the price, for the "as of" caption. */
      asOf: string;
      stale: boolean;
    }
  | {
      source: "manual";
      value: Paise;
      /** A kind a price could value, but none matched: shown as "manual value". */
      priceable: boolean;
    }
  | {
      /** Grown from the record's own value by a known schedule (ADR-0113 §1). */
      source: "estimated";
      /** `schedule`: money lent's interest or a chit's instalments (#299). */
      basis: "accrued" | "schedule" | "depreciated";
      value: Paise;
      /** The base: the record's own `value` on this date (ADR-0113 §2). */
      from: string;
      /** Interest is counted to this date. */
      through: string;
      /** A rate past the table's declared end stands in (ADR-0114 §3). */
      carried: boolean;
      /** A won chit's instalments still to pay (#315): a liability on the same record. */
      owed?: Paise;
    };

const manual = (
  data: AssetData | LiabilityData,
  priceable = true,
): Valuation => ({ source: "manual", value: netWorthValue(data), priceable });

const isStale = (now: Date, ...files: (Universe | undefined)[]) =>
  files.some(
    (u) => u && now.getTime() - Date.parse(u.fetchedAt) > STALE_AFTER_MS,
  );

/** The universe that priced a currency: none for INR, else FX. */
const fxFile = (universes: Universes, currency: string) =>
  currency === "INR" ? undefined : universes.fx;

/**
 * Rupees for `weightMg` of a metal at `perGram` (24k), prorated to `karat`/24 and rounded
 * half-up to the paisa once. Undefined past the safe-integer range.
 */
export function metalValue(
  weightMg: number,
  karat: number,
  perGram: string,
): Paise | undefined {
  if (!isPrice(perGram)) return undefined;
  // price in 10⁻¹² rupees per gram; paise = mg/1000 × k/24 × price × 100 / 10¹².
  const n = BigInt(weightMg) * BigInt(karat) * toPriceUnits(perGram);
  const d = BigInt(24) * BigInt(10) ** BigInt(13);
  const paise = (n * BigInt(2) + d) / (d * BigInt(2));
  return paise > BigInt(Number.MAX_SAFE_INTEGER) ? undefined : Number(paise);
}

function priced(
  data: Extract<AssetData, { instrument: unknown }>,
  universes: Universes,
  now: Date,
): Valuation {
  const quote = lookup(universes, data.instrument);
  if (!quote) return manual(data);
  const fx = fxRate(universes, quote.currency);
  if (!fx) return manual(data);
  try {
    return {
      source: "market",
      value: marketValue(data.quantity, quote.price, fx),
      asOf: quote.date,
      stale: isStale(
        now,
        universes[data.instrument.source],
        fxFile(universes, quote.currency),
      ),
    };
  } catch {
    return manual(data);
  }
}

/**
 * What an asset is worth now: from a price when one matches, else grown from its own value
 * when its kind accrues (`legs` are the record's own), else its manual value.
 */
export function valuation(
  data: AssetData,
  universes: Universes,
  now: Date,
  legs: readonly Leg[] = [],
): Valuation {
  switch (data.kind) {
    case "mutualFund":
    case "stock":
    case "usStock":
    case "crypto":
      return priced(data, universes, now);
    // Vested units only, derived from the grant when there is one; `unvested` never counts.
    case "rsu":
      return priced(
        { ...data, quantity: rsuSplit(data, istDate(now)).vested },
        universes,
        now,
      );
    case "nps": {
      if (!data.instrument || data.quantity === undefined) return manual(data);
      const quote = lookup(universes, data.instrument);
      if (!quote) return manual(data);
      try {
        return {
          source: "market",
          value: marketValue(data.quantity, quote.price, INR),
          asOf: quote.date,
          stale: isStale(now, universes.nps),
        };
      } catch {
        return manual(data);
      }
    }
    case "foreignBank": {
      const fx = fxRate(universes, data.currency);
      if (!fx || data.currency === "INR") return manual(data);
      // balanceMinor is hundredths of the currency; units are 10⁻⁸.
      const units = formatUnits(BigInt(data.balanceMinor) * BigInt(1_000_000));
      try {
        return {
          source: "market",
          value: marketValue(units, fx, INR),
          asOf: universes.fx?.date ?? "",
          stale: isStale(now, universes.fx),
        };
      } catch {
        return manual(data);
      }
    }
    case "preciousMetal": {
      const metal = universes.metal;
      const code = data.metal === "gold" ? "gold999" : "silver999";
      if (!data.weightMg || !metal || !Object.hasOwn(metal.prices, code))
        return manual(data);
      // Silver is priced at 999 whatever its karat field says.
      const karat = data.metal === "gold" ? (data.karat ?? 24) : 24;
      const value = metalValue(data.weightMg, karat, metal.prices[code]);
      if (value === undefined) return manual(data);
      const asOf =
        metal.dates && Object.hasOwn(metal.dates, code)
          ? metal.dates[code]
          : metal.date;
      return { source: "market", value, asOf, stale: isStale(now, metal) };
    }
    // Won: ₹0 as an asset, the rest of its instalments owed (#315, ADR-0113 §8).
    case "chitFund": {
      const won = chitWon(data, istDate(now));
      if (!won) return estimate(data, legs, now);
      return {
        source: "estimated",
        basis: "schedule",
        value: 0,
        from: data.asOf,
        through: won.through,
        carried: false,
        owed: won.owed,
      };
    }
    // Down an opt-in curve from the record's own value (#300); with none it stays manual.
    case "vehicle": {
      if (!data.depreciation) return manual(data, false);
      const through = istDate(now);
      return {
        source: "estimated",
        basis: "depreciated",
        value: depreciate(data.value, data.asOf, through, data.depreciation),
        from: data.asOf,
        through,
        carried: false,
      };
    }
    default:
      return estimate(data, legs, now);
  }
}

/** Grown from the record's own value by its kind's schedule, else its manual value. */
function estimate(data: AssetData, legs: readonly Leg[], now: Date): Valuation {
  const a = accrue(data, legs, istDate(now));
  if (!a) return manual(data, false);
  return {
    source: "estimated",
    basis:
      data.kind === "moneyLent" || data.kind === "chitFund"
        ? "schedule"
        : "accrued",
    value: a.value,
    from: data.asOf,
    through: a.through,
    carried: a.carried,
  };
}

/**
 * The liability an asset's valuation carries, owned as the asset is: a won chit's remaining
 * instalments (#315). Empty for everything else, so a negative asset value never appears.
 */
export function owedItems(data: AssetData, v: Valuation): BalanceItem[] {
  if (v.source !== "estimated" || !v.owed) return [];
  return [
    {
      side: "liability",
      value: v.owed,
      includeInNetWorth: data.includeInNetWorth,
      owners: data.owners,
    },
  ];
}

/** Every record's net-worth item, valued: the input `netWorth()` / `allLenses()` expect. */
export function valuedItems(
  assets: readonly AssetData[],
  liabilities: readonly LiabilityData[],
  universes: Universes,
  now: Date,
): BalanceItem[] {
  return [
    ...assets.flatMap((a) => {
      const v = valuation(a, universes, now);
      return [{ ...assetItem(a), value: v.value }, ...owedItems(a, v)];
    }),
    ...liabilities.map(liabilityItem),
  ];
}

/** The oldest market price among `valuations`, whether any is stale, and any estimate. */
export function priceSummary(valuations: readonly Valuation[]): {
  asOf?: string;
  stale: boolean;
  estimated: boolean;
} {
  let asOf: string | undefined;
  let stale = false;
  let estimated = false;
  for (const v of valuations) {
    estimated ||= v.source === "estimated";
    if (v.source !== "market") continue;
    if (asOf === undefined || v.asOf < asOf) asOf = v.asOf;
    stale ||= v.stale;
  }
  return { asOf, stale, estimated };
}
