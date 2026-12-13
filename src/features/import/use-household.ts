"use client";

import { useMemo } from "react";
import type { Household } from "@/domain/import/resolve";
import { householdOf } from "@/domain/import/review";
import type { TypedRecords } from "@/domain/records/typed";
import { useMemberIds } from "@/features/household/use-member-ids";
import { useHouseholdSync } from "@/features/sync/sync-provider";

/** The review's household: the importer, every member (named or not, #288) and goals. */
export function useImportHousehold(typed: TypedRecords): Household {
  const sync = useHouseholdSync();
  const me = sync?.userId ?? "";
  const memberIds = useMemberIds(sync?.householdId);
  return useMemo(
    () => householdOf(typed, me, memberIds),
    [typed, me, memberIds],
  );
}
