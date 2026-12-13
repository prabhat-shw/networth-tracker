/**
 * RSU/ESPP vesting (#298, ADR-0113 §6–7). Pure, integer units (10⁻⁸). A grant of `granted`
 * units vests in equal tranches every `schedule` period from `vestingStart` until
 * `vestMonths`; nothing vests before `cliffMonths`, and the tranches due by then vest on the
 * cliff together. Rounding goes to the last tranche, so a fully vested grant is exact.
 */
import type { AssetData } from "../records/asset";
import { formatUnits, toUnits } from "../units";
import { monthPosition } from "./calendar";

export const PERIOD_MONTHS = { monthly: 1, quarterly: 3, yearly: 12 } as const;

export interface Grant {
  granted: string;
  vestingStart: string;
  schedule: keyof typeof PERIOD_MONTHS;
  vestMonths: number;
  cliffMonths?: number;
}

/** Whole months from `start` to `date` on `start`'s anniversaries; negative before it. */
const monthsSince = (start: string, date: string) =>
  monthPosition(start, date).k;

/** Units vested on `date` (that day's vest included), as a quantity string. */
export function vestedUnits(grant: Grant, date: string): string {
  const period = PERIOD_MONTHS[grant.schedule];
  const tranches = Math.ceil(grant.vestMonths / period);
  const elapsed = monthsSince(grant.vestingStart, date);
  if (elapsed < (grant.cliffMonths ?? 0) || elapsed < 1) return "0";
  // Tranche k vests at min(k × period, vestMonths) months.
  let due = 0;
  for (let k = 1; k <= tranches; k++)
    if (Math.min(k * period, grant.vestMonths) <= elapsed) due = k;
  const total = toUnits(grant.granted);
  return formatUnits((total * BigInt(due)) / BigInt(tranches));
}

type Rsu = Extract<AssetData, { kind: "rsu" }>;

/** The grant an RSU record describes, when it carries one (ADR-0113 §6). */
export function grantOf(data: Rsu): Grant | undefined {
  if (data.granted === undefined || data.vestMonths === undefined)
    return undefined;
  return {
    granted: data.granted,
    vestingStart: data.vestingStart,
    schedule: data.schedule,
    vestMonths: data.vestMonths,
    ...(data.cliffMonths !== undefined
      ? { cliffMonths: data.cliffMonths }
      : {}),
  };
}

/**
 * Vested and unvested units on `date`: derived from the grant when the record has one,
 * else the stored `quantity` / `unvested` pair. Unvested units never count (UX §4.2).
 */
export function rsuSplit(
  data: Rsu,
  date: string,
): { vested: string; unvested: string } {
  const grant = grantOf(data);
  if (!grant) return { vested: data.quantity, unvested: data.unvested };
  const vested = vestedUnits(grant, date);
  return {
    vested,
    unvested: formatUnits(toUnits(grant.granted) - toUnits(vested)),
  };
}
