/**
 * Imported records against the household's existing ones (ADR-0090), so importing the same
 * file twice creates nothing new. Each record gets a fingerprint — kind + instrument for a
 * priced holding, else kind + name + institution or counterparty — and each import row is
 * planned as create, update, skip or ask. Pure: M6's statement imports reuse it.
 */
import type { Entry, TypedRecords } from "@/domain/records/typed";
import {
  dryRun,
  type ImportData,
  type ImportType,
  type Resolved,
  sameName,
} from "./resolve";

export interface Existing {
  id: string;
  type: ImportType;
  data: ImportData;
}

export type Plan =
  | { action: "create" }
  /** `data` is the existing record with the file's filled-in keys over it. */
  | { action: "update"; id: string; data: ImportData; issues: string[] }
  | {
      action: "skip";
      /** `unchanged`: the record already says this. `older`: the app's value is newer.
       * `repeat`: an earlier row of this import has the same fingerprint. */
      reason: "unchanged" | "older" | "repeat";
      id?: string;
      row?: number;
    }
  /** More than one existing record matches: the review step asks which. */
  | { action: "ask"; ids: string[] };

type Fingerprinted = { type: ImportType; data: ImportData };

/** The identity of a record for dedupe; equal fingerprints are the same holding. */
export function fingerprint({ type, data }: Fingerprinted): string {
  const d = data as Record<string, unknown>;
  const inst = d.instrument as { source: string; code: string } | undefined;
  if (inst)
    return `${type}:${data.kind}:@${inst.source}:${inst.code.trim().toUpperCase()}`;
  const where =
    data.institution ??
    (d.counterparty as string | undefined) ??
    (d.beneficiary as string | undefined) ??
    "";
  return `${type}:${data.kind}:${sameName(data.name)}|${sameName(where)}`;
}

/** The live, readable assets and liabilities: what an import can match. */
export function existingOf(typed: TypedRecords): Existing[] {
  const ok = <T extends ImportData>(type: ImportType, list: Entry<T>[]) =>
    list.flatMap((e) =>
      e.result.status === "ok"
        ? [{ id: e.id, type, data: e.result.value }]
        : [],
    );
  return [...ok("asset", typed.asset), ...ok("liability", typed.liability)];
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return (
    ka.length === kb.length &&
    ka.every((k) =>
      same(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k],
      ),
    )
  );
}

/** One plan per resolved row, in order. Only resolved data is compared, never sent. */
export function planImport(
  rows: readonly Pick<Resolved, "type" | "data" | "filled">[],
  existing: readonly Existing[],
): Plan[] {
  const byPrint = new Map<string, Existing[]>();
  for (const e of existing) {
    const key = fingerprint(e);
    byPrint.set(key, [...(byPrint.get(key) ?? []), e]);
  }
  const seen = new Map<string, number>();

  return rows.map((row, i): Plan => {
    const key = fingerprint(row);
    const first = seen.get(key);
    if (first !== undefined)
      return { action: "skip", reason: "repeat", row: first };
    seen.set(key, i);

    const matches = byPrint.get(key) ?? [];
    if (!matches.length) return { action: "create" };
    if (matches.length > 1)
      return { action: "ask", ids: matches.map((m) => m.id) };
    const [old] = matches;
    if (row.data.asOf < old.data.asOf)
      return { action: "skip", reason: "older", id: old.id };

    const incoming = row.data as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...old.data };
    for (const k of row.filled) merged[k] = incoming[k];
    if (
      row.filled.every((k) =>
        same(merged[k], (old.data as Record<string, unknown>)[k]),
      )
    )
      return { action: "skip", reason: "unchanged", id: old.id };
    const data = merged as unknown as ImportData;
    return {
      action: "update",
      id: old.id,
      data,
      issues: dryRun(old.type, data),
    };
  });
}
