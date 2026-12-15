/**
 * Read side of the record envelope (ADR-0003, ADR-0021, ADR-0045): a member pulls their
 * household's ciphertext by the server's `seq` cursor. The server returns opaque bytes as
 * base64url and never decodes them. Push lives in `records-push.ts`.
 */
import { and, asc, eq, gt } from "drizzle-orm";
import { restoredSeq } from "@/domain/restore-era";
import { households, records } from "./db/schema";
import { deny, type GuardDeps, guardHousehold } from "./guard";

export const PAGE_SIZE = 500;

export interface RecordEnvelope {
  id: string;
  householdId: string;
  version: number;
  seq: number;
  updatedAt: string;
  ciphertext: string;
  deleted: boolean;
}

export const toEnvelope = (r: typeof records.$inferSelect): RecordEnvelope => ({
  id: r.id,
  householdId: r.householdId,
  version: r.version,
  seq: r.seq,
  updatedAt: r.updatedAt.toISOString(),
  ciphertext: Buffer.from(r.ciphertext).toString("base64url"),
  deleted: r.deleted,
});

export async function listRecords(
  deps: GuardDeps,
  request: Request,
  householdId: string,
): Promise<Response> {
  const guard = await guardHousehold(deps, request.headers, householdId);
  if (!guard.ok) return guard.response;

  const raw = new URL(request.url).searchParams.get("since") ?? "0";
  if (!/^\d{1,15}$/.test(raw)) return deny(400);
  const since = Number(raw);

  // Read before the rows: a write that lands in between then only makes the client look again.
  const [hh] = await deps.db
    .select({ seq: households.recordSeq })
    .from(households)
    .where(eq(households.id, householdId));
  const rows = await deps.db
    .select()
    .from(records)
    .where(and(eq(records.householdId, householdId), gt(records.seq, since)))
    .orderBy(asc(records.seq))
    .limit(PAGE_SIZE);
  const body: { records: RecordEnvelope[]; restoredSeq: number } = {
    records: rows.map(toEnvelope),
    restoredSeq: restoredSeq(hh?.seq ?? 0),
  };
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
