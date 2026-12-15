import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db/client";
import { safeRoute } from "@/server/safe-log";
import { endSession, listSessions, type SessionsDeps } from "@/server/sessions";

export const dynamic = "force-dynamic";

const deps = (): SessionsDeps => ({
  db: getDb(),
  currentSession: async (headers) =>
    (await getAuth().api.getSession({ headers }))?.session ?? null,
});

/** The caller's signed-in devices, and signing one out (ADR-0128). */
export const GET = safeRoute((request) => listSessions(deps(), request));
export const DELETE = safeRoute((request) => endSession(deps(), request));
