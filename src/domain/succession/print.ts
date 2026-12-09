/**
 * The opt-in accounts list on a printed succession packet (ADR-0097 §6, #248): each asset and
 * liability the author owns, by name, kind, institution, owners and nominee yes/no. Fields are
 * picked one by one, so a value, folio, registration, address or total can never reach paper.
 */
import { ASSET_LABEL, LIABILITY_LABEL } from "@/domain/records/kind-labels";
import type { TypedRecords } from "@/domain/records/typed";

export interface PrintAccount {
  name: string;
  kind: string;
  side: "asset" | "liability";
  institution?: string;
  owners: string[];
  /** Assets only: whether a nominee is recorded. */
  nominee?: boolean;
}

export function printAccounts(
  typed: Pick<TypedRecords, "asset" | "liability">,
  memberId: string,
  nameOf: (memberId: string) => string,
): PrintAccount[] {
  const out: PrintAccount[] = [];
  const owns = (owners: readonly { memberId: string }[]) =>
    owners.some((o) => o.memberId === memberId);
  for (const e of typed.asset) {
    if (e.result.status !== "ok") continue;
    const a = e.result.value;
    if (!owns(a.owners)) continue;
    out.push({
      name: a.name,
      kind: ASSET_LABEL[a.kind],
      side: "asset",
      institution: a.institution,
      owners: a.owners.map((o) => nameOf(o.memberId)),
      nominee: (a.nominees?.length ?? 0) > 0,
    });
  }
  for (const e of typed.liability) {
    if (e.result.status !== "ok") continue;
    const l = e.result.value;
    if (!owns(l.owners)) continue;
    out.push({
      name: l.name,
      kind: LIABILITY_LABEL[l.kind],
      side: "liability",
      institution: l.institution,
      owners: l.owners.map((o) => nameOf(o.memberId)),
    });
  }
  const side = (a: PrintAccount) => (a.side === "asset" ? 0 : 1);
  return out.sort(
    (a, b) => side(a) - side(b) || a.name.localeCompare(b.name, "en-IN"),
  );
}
