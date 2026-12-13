"use client";

import { useCallback, useMemo } from "react";
import { legsByAccount } from "@/domain/estimates/accrual";
import { type Valuation, valuation } from "@/domain/prices/valuation";
import {
  type KnownType,
  ownProfile,
  prepareWrite,
  type TypeData,
  typeRecords,
} from "@/domain/records/typed";
import { packetsByAuthor } from "@/domain/succession/packet";
import { useHouseholdSync, useRecords, useUniverses } from "./sync-provider";

/** The live records, typed per envelope type (ADR-0054). Recomputed only when they change. */
export function useTypedRecords() {
  const records = useRecords();
  return useMemo(() => typeRecords(records), [records]);
}

export const useAssets = () => useTypedRecords().asset;
export const useLiabilities = () => useTypedRecords().liability;
export const useGoals = () => useTypedRecords().goal;
export const useMembers = () => useTypedRecords().profiles;

/** Each account's readable legs, by record id. */
export function useLegsByAccount() {
  const transactions = useTypedRecords().transaction;
  return useMemo(
    () =>
      legsByAccount(
        transactions.flatMap((e) =>
          e.result.status === "ok" ? [e.result.value] : [],
        ),
      ),
    [transactions],
  );
}

/**
 * What each readable asset is worth now, by record id (ADR-0064 §2, ADR-0113): from the
 * cached prices when one matches, else grown from its own value and legs when its kind
 * accrues, else the manual value. Derived on read, never saved.
 */
export function useValuations(): ReadonlyMap<string, Valuation> {
  const assets = useAssets();
  const legs = useLegsByAccount();
  const universes = useUniverses();
  return useMemo(() => {
    const now = new Date();
    const out = new Map<string, Valuation>();
    for (const e of assets)
      if (e.result.status === "ok")
        out.set(
          e.id,
          valuation(e.result.value, universes, now, legs.get(e.id) ?? []),
        );
    return out;
  }, [assets, legs, universes]);
}

/** This member's own profile, or undefined until they set a name. */
export function useOwnProfile() {
  const typed = useTypedRecords();
  const userId = useHouseholdSync()?.userId;
  return userId ? ownProfile(typed, userId) : undefined;
}

/**
 * Succession packets (ADR-0097): this member's own, if written, and everyone else's, one
 * per author. Only valid self-written packets count; another's edit is an error entry.
 */
export function useSuccession() {
  const entries = useTypedRecords().succession;
  const userId = useHouseholdSync()?.userId;
  return useMemo(() => {
    const byAuthor = packetsByAuthor(entries);
    const mine = userId ? byAuthor.get(userId) : undefined;
    const others = [...byAuthor.values()].filter((e) => e !== mine);
    return { userId, mine, others };
  }, [entries, userId]);
}

/**
 * Validated writes. `save` throws `InvalidRecordError` before anything is sealed when the
 * data is invalid, or when the stored record is another type, newer or unreadable here.
 */
export function useRecordWriter() {
  const sync = useHouseholdSync();
  const records = useRecords();
  const save = useCallback(
    async <K extends KnownType>(type: K, data: TypeData[K], id?: string) => {
      if (!sync) throw new Error("sync not started");
      const existing = id ? records.find((r) => r.id === id) : undefined;
      const w = prepareWrite(type, data, existing);
      return sync.write(
        id ?? crypto.randomUUID(),
        w.type,
        w.data,
        false,
        w.schemaVersion,
      );
    },
    [sync, records],
  );
  /** A tombstone keeps no data, so any record may be deleted (ADR-0051). */
  const remove = useCallback(
    async (id: string) => {
      if (!sync) throw new Error("sync not started");
      const existing = records.find((r) => r.id === id);
      if (!existing) return;
      return sync.write(id, existing.type, null, true, existing.schemaVersion);
    },
    [sync, records],
  );
  return { save, remove };
}
