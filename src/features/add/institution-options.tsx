"use client";

import { useMemo } from "react";
import { knownInstitutions } from "@/domain/records/institutions";
import { useTypedRecords } from "@/features/sync/typed-records";

/** The `list` id the Institution field points at. */
export const INSTITUTION_LIST_ID = "nwt-institutions";

/**
 * Suggestions for the Institution field (#34, ADR-0086): the names the household has already
 * typed on its assets and liabilities, read from the decrypted records in memory. The field
 * sets `autoComplete="off"` so the browser keeps no copy of its own in form history.
 */
export function InstitutionOptions() {
  const typed = useTypedRecords();
  const names = useMemo(
    () =>
      knownInstitutions(
        [...typed.asset, ...typed.liability].flatMap((e) =>
          e.result.status === "ok" ? [e.result.value] : [],
        ),
      ),
    [typed],
  );
  return (
    <datalist id={INSTITUTION_LIST_ID}>
      {names.map((n) => (
        <option key={n} value={n} />
      ))}
    </datalist>
  );
}
