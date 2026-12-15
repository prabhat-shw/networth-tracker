import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db/client";
import { serveBenchmark } from "@/server/price-series";
import { safeRoute } from "@/server/safe-log";

export const dynamic = "force-dynamic";

/** The whole Nifty 50 series, the same bytes for every caller (ADR-0080). */
export const GET = safeRoute((request) =>
  serveBenchmark(
    {
      db: getDb(),
      sessionUser: async (headers) =>
        (await getAuth().api.getSession({ headers }))?.user.id ?? null,
    },
    request,
  ),
);
