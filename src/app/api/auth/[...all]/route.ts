import { getAuth } from "@/server/auth";
import { safeRoute } from "@/server/safe-log";

export const dynamic = "force-dynamic";

/** Better Auth owns everything under /api/auth (ADR-0020). */
const handle = safeRoute((request) => getAuth().handler(request));

export { handle as GET, handle as POST };
