/**
 * The interim spreadsheet's `Owners` cell → names and shares in basis points (ADR-0088).
 * `Me 50; Asha 50` (or `Me 50%, Asha 50%`); a single name may omit its share (100%); blank
 * means "just me". Names stay names here: matching them to household members is the
 * resolve step's job (#222), which asks rather than guesses.
 */

import { parsePercent } from "@/domain/money";
import { FULL_BPS } from "@/domain/records/common";
import { decimalCell } from "./cells";

export interface OwnerShare {
  name: string;
  shareBps: number;
}

export type OwnersResult =
  | { ok: true; owners: OwnerShare[] }
  | { ok: false; reason: string };

/** Whoever the importing member is: what a blank `Owners` cell means. */
export const ME = "Me";

const fail = (reason: string): OwnersResult => ({ ok: false, reason });

export function parseOwners(cell: string): OwnersResult {
  const parts = cell
    .split(/[;,]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0)
    return { ok: true, owners: [{ name: ME, shareBps: FULL_BPS }] };

  const owners: { name: string; shareBps: number | null }[] = [];
  for (const part of parts) {
    const m = /^(.*?)\s*(?:(\d[\d.]*)\s*%?)?$/.exec(part);
    const name = (m?.[1] ?? "").replace(/\s+/g, " ").trim();
    if (!name) return fail(`Owners: "${part}" has no name`);
    if (!m?.[2]) {
      owners.push({ name, shareBps: null });
      continue;
    }
    const pct = decimalCell(m[2], 2);
    const bps = pct === null ? null : parsePercent(pct);
    if (bps === null || bps === 0)
      return fail(`Owners: can't read ${name}'s share "${m[2]}"`);
    owners.push({ name, shareBps: bps });
  }

  const seen = new Set<string>();
  for (const o of owners) {
    const key = o.name.toLowerCase();
    if (seen.has(key)) return fail(`Owners: ${o.name} is listed twice`);
    seen.add(key);
  }
  if (owners.length === 1 && owners[0].shareBps === null)
    return { ok: true, owners: [{ name: owners[0].name, shareBps: FULL_BPS }] };
  const missing = owners.find((o) => o.shareBps === null);
  if (missing) return fail(`Owners: ${missing.name} has no share`);

  const total = owners.reduce((t, o) => t + (o.shareBps ?? 0), 0);
  if (total !== FULL_BPS)
    return fail(`Owners: shares add up to ${total / 100}%, not 100%`);
  return { ok: true, owners: owners as OwnerShare[] };
}
