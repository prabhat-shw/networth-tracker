/**
 * The caller's signed-in devices (ADR-0128): list them, end one. Not Better Auth's own
 * `/list-sessions`: that hands every session token to the page and refuses a session older than
 * a day, which is most of them. Here a session is named by its id, and no token leaves the server.
 */
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { session } from "./db/schema";
import { type Db, deny, UUID } from "./guard";
import { readBody } from "./members";

export interface SessionsDeps {
  db: Db;
  currentSession(
    headers: Headers,
  ): Promise<{ id: string; userId: string } | null>;
}

export async function listSessions(
  deps: SessionsDeps,
  request: Request,
): Promise<Response> {
  const mine = await deps.currentSession(request.headers);
  if (!mine) return deny(401);
  const rows = await deps.db
    .select({
      id: session.id,
      userAgent: session.userAgent,
      signedInAt: session.createdAt,
      lastSeenAt: session.updatedAt,
    })
    .from(session)
    .where(
      and(eq(session.userId, mine.userId), gt(session.expiresAt, sql`now()`)),
    )
    .orderBy(desc(session.updatedAt));
  return Response.json(
    { sessions: rows.map((r) => ({ ...r, current: r.id === mine.id })) },
    { headers: { "cache-control": "no-store" } },
  );
}

/**
 * `DELETE` `{ id }`: that device's next request gets a 401. Always 204 for a well-formed id, so
 * the answer doesn't say whether someone else's session exists.
 */
export async function endSession(
  deps: SessionsDeps,
  request: Request,
): Promise<Response> {
  const mine = await deps.currentSession(request.headers);
  if (!mine) return deny(401);
  const body = await readBody(request, ["id"]);
  if (body instanceof Response) return body;
  if (typeof body.id !== "string" || !UUID.test(body.id)) return deny(400);
  await deps.db
    .delete(session)
    .where(and(eq(session.id, body.id), eq(session.userId, mine.userId)));
  return new Response(null, { status: 204 });
}
