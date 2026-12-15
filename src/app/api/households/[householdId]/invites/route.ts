import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db/client";
import type { GuardDeps } from "@/server/guard";
import { cancelInvite } from "@/server/households";
import { inviteMember, listInvites } from "@/server/members";
import { safeRoute } from "@/server/safe-log";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ householdId: string }> };

const deps = (): GuardDeps => ({
  db: getDb(),
  sessionUser: async (headers) =>
    (await getAuth().api.getSession({ headers }))?.user.id ?? null,
});

/** Household invites: list open ones, invite an email (ADR-0023). */
export const GET = safeRoute(async (request, { params }: Ctx) =>
  listInvites(deps(), request, (await params).householdId),
);
export const POST = safeRoute(async (request, { params }: Ctx) =>
  inviteMember(deps(), request, (await params).householdId),
);
/** A member cancels an invite, `{ emailHash }` in the body (#52). */
export const DELETE = safeRoute(async (request, { params }: Ctx) =>
  cancelInvite(deps(), request, (await params).householdId),
);
