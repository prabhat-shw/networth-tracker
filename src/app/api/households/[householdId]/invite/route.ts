import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db/client";
import { declineInvite } from "@/server/households";
import { safeRoute } from "@/server/safe-log";

export const dynamic = "force-dynamic";

/** The signed-in invitee declines their own invite to this household (#52). */
export const DELETE = safeRoute(
  async (request, { params }: { params: Promise<{ householdId: string }> }) => {
    return declineInvite(
      {
        db: getDb(),
        sessionUser: async (headers) =>
          (await getAuth().api.getSession({ headers }))?.user.id ?? null,
      },
      request,
      (await params).householdId,
    );
  },
);
