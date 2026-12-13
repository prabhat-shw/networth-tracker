"use client";

import { useEffect, useState } from "react";
import { httpPanelApi, type PanelApi } from "./panel-client";

const NONE: readonly string[] = [];

/**
 * The household's member ids from `/members` (#288): who can own a record, named or not.
 * Empty until loaded, offline, or on failure; callers still know the signed-in member.
 */
export function useMemberIds(
  householdId: string | undefined,
  api: Pick<PanelApi, "members"> = httpPanelApi,
): readonly string[] {
  const [ids, setIds] = useState(NONE);
  useEffect(() => {
    if (!householdId) return;
    let live = true;
    api.members(householdId).then(
      (members) => live && setIds(members.map((m) => m.userId)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [householdId, api]);
  return ids;
}
