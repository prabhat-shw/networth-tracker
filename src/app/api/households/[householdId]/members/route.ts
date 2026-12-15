import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db/client";
import type { GuardDeps } from "@/server/guard";
import { addMember, listMembers } from "@/server/members";
import { safeRoute } from "@/server/safe-log";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ householdId: string }> };

const deps = (): GuardDeps => ({
  db: getDb(),
  sessionUser: async (headers) =>
    (await getAuth().api.getSession({ headers }))?.user.id ?? null,
});

/** Own wrapped HDK and members' public keys; relay a wrap to an invitee (ADR-0023). */
export const GET = safeRoute(async (request, { params }: Ctx) =>
  listMembers(deps(), request, (await params).householdId),
);
export const POST = safeRoute(async (request, { params }: Ctx) =>
  addMember(deps(), request, (await params).householdId),
);
