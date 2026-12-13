/**
 * Vested RSU tranches as tax lots (#312, ADR-0119). A read never writes (ADR-0113 §7): these
 * plan what "Record N vested" would add, and the UI writes it only on confirm. Pure, integer
 * units (10⁻⁸) and paise.
 */
import type { Paise } from "../money";
import { marketValue } from "../prices/price";
import { fxRate, lookup, type Universes } from "../prices/universe";
import type { AssetData } from "../records/asset";
import type { Lot } from "../records/common";
import { formatUnits, sumUnits, toUnits } from "../units";
import { addMonths } from "./calendar";
import { type Grant, grantOf, PERIOD_MONTHS, vestedUnits } from "./vesting";

type Rsu = Extract<AssetData, { kind: "rsu" }>;

/** One vest date and the units it adds. */
export interface Tranche {
  date: string;
  quantity: string;
}

/**
 * Every vest of `grant`, oldest first. Tranches due before the cliff vest on the cliff
 * together, so they are one tranche. Units are `vestedUnits` on each date less the date
 * before, so they always add up to the grant.
 */
export function tranches(grant: Grant): Tranche[] {
  const period = PERIOD_MONTHS[grant.schedule];
  const count = Math.ceil(grant.vestMonths / period);
  const cliff = grant.cliffMonths ?? 0;
  const out: Tranche[] = [];
  let before = BigInt(0);
  for (let k = 1; k <= count; k++) {
    const months = Math.max(Math.min(k * period, grant.vestMonths), cliff);
    const date = addMonths(grant.vestingStart, months);
    if (out.at(-1)?.date === date) continue;
    const upTo = toUnits(vestedUnits(grant, date));
    out.push({ date, quantity: formatUnits(upTo - before) });
    before = upTo;
  }
  return out;
}

/**
 * The tranches vested by `date` that the record's lots don't hold yet. Lots are matched by
 * units, oldest tranche first, so a tranche the lots partly hold is offered for the rest, and
 * once the lots hold every vested unit nothing is (re-recording adds nothing).
 */
export function pendingTranches(data: Rsu, date: string): Tranche[] {
  const grant = grantOf(data);
  if (!grant) return [];
  const held = sumUnits(data.lots ?? []);
  let upTo = BigInt(0);
  const out: Tranche[] = [];
  for (const t of tranches(grant)) {
    if (t.date > date) break;
    const from = upTo;
    upTo += toUnits(t.quantity);
    if (upTo <= held) continue;
    const quantity = upTo - (from > held ? from : held);
    out.push({ date: t.date, quantity: formatUnits(quantity) });
  }
  return out;
}

/** A lot's whole cost: units × the per-unit cost, rounded half-up to the paisa (ADR-0063). */
export function lotCost(quantity: string, perUnit: Paise): Paise {
  const scale = BigInt(10 ** 8);
  const n = toUnits(quantity) * BigInt(perUnit);
  return Number((n * BigInt(2) + scale) / (scale * BigInt(2)));
}

/**
 * The prefill for a vest's per-unit cost: the latest price in rupees (× FX), because the
 * device keeps no older universe (ADR-0119). Undefined when no price matches.
 */
export function latestUnitPrice(
  data: Rsu,
  universes: Universes,
): Paise | undefined {
  const quote = lookup(universes, data.instrument);
  const fx = quote && fxRate(universes, quote.currency);
  if (!quote || !fx) return undefined;
  try {
    return marketValue("1", quote.price, fx);
  } catch {
    return undefined;
  }
}

/**
 * The record after recording `vests` (each tranche with its per-unit cost in paise): one lot
 * per vest date, appended, and the stored `quantity` / `unvested` pair moved to match the
 * lots, so the kind schema's "lots add up" rule holds.
 */
export function recordVests(
  data: Rsu,
  vests: readonly (Tranche & { perUnit: Paise })[],
): Rsu {
  if (vests.length === 0) return data;
  const added: Lot[] = vests.map((v) => ({
    quantity: v.quantity,
    cost: lotCost(v.quantity, v.perUnit),
    acquired: v.date,
  }));
  const lots = [...(data.lots ?? []), ...added];
  const held = sumUnits(lots);
  const granted = data.granted === undefined ? held : toUnits(data.granted);
  const left = granted > held ? granted - held : BigInt(0);
  return {
    ...data,
    lots,
    quantity: formatUnits(held),
    unvested: formatUnits(left),
  };
}
