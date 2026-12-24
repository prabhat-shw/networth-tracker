"use client";
/**
 * Who is signed in, when the server can't say (ADR-0132): the last identity it confirmed. Its
 * "nobody" wins over the copy and deletes it.
 */
import { useEffect, useMemo, useState } from "react";
import { httpHouseholdApi } from "@/features/household/household-client";
import { fetchVault, httpFirstRunApi } from "@/features/onboarding/first-run";
import {
  forgetKept,
  isSignedOut,
  isUnreachable,
  type KeptIdentity,
  keepIdentity,
  keptFirstRunApi,
  keptHouseholdApi,
  keptIdentity,
  keptVault,
} from "./kept";
import { type KeptStore, keptStore } from "./kept-store";

export interface LiveSession {
  data: { user: { id: string; email: string } } | null;
  error: unknown;
  isPending: boolean;
}

export interface Who {
  pending: boolean;
  userId: string | null;
  email: string | null;
}

/** `kept`: undefined while it hasn't been read, null when there is none. */
export function chooseIdentity(
  live: LiveSession,
  kept: KeptIdentity | null | undefined,
): Who {
  const user = live.data?.user;
  if (user) return { pending: false, userId: user.id, email: user.email };
  if (!live.isPending && isSignedOut(live.error))
    return { pending: false, userId: null, email: null };
  // Kept through a refetch too: Better Auth reports a signed-out session pending again.
  if (kept) return { pending: false, ...kept };
  const unreachable = live.error != null && isUnreachable(live.error);
  return {
    pending: live.isPending || (unreachable && kept === undefined),
    userId: null,
    email: null,
  };
}

export function useKeptSession(
  live: LiveSession,
  store: KeptStore = keptStore,
): Who {
  const [kept, setKept] = useState<KeptIdentity | null | undefined>();
  const user = live.data?.user;
  const userId = user?.id;
  const email = user?.email;
  const unreachable = !user && live.error != null && isUnreachable(live.error);
  const signedOut = !live.isPending && !user && isSignedOut(live.error);

  useEffect(() => {
    if (!userId || !email) return;
    keepIdentity({ userId, email }, store).catch(() => {});
    setKept(null);
  }, [userId, email, store]);

  useEffect(() => {
    if (!unreachable) return;
    let on = true;
    keptIdentity(store).then((who) => on && setKept(who));
    return () => {
      on = false;
    };
  }, [unreachable, store]);

  useEffect(() => {
    if (!signedOut) return;
    setKept(null);
    forgetKept(store).catch(() => {});
  }, [signedOut, store]);

  return chooseIdentity(live, kept);
}

/** The gate's vault calls and household API, kept in and read from this user's device copy. */
export function useKept(userId: string | null) {
  return useMemo(
    () =>
      userId
        ? {
            loadVault: keptVault(userId, fetchVault),
            householdApi: keptHouseholdApi(userId, httpHouseholdApi),
            firstRunApi: keptFirstRunApi(userId, httpFirstRunApi),
          }
        : {},
    [userId],
  );
}
