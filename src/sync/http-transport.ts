/**
 * The engine's transport over the household records routes (CONTRACT.md *Records*,
 * ADR-0045). Only sealed bytes, ids and versions are sent; ciphertext travels as base64url.
 */
import { fromBase64url, toBase64url } from "@/crypto/wire";
import { fetchWithin, PUSH_LIMIT_MS, STARTUP_LIMIT_MS } from "@/lib/time-limit";
import type { RemoteEnvelope, Transport } from "./engine";

interface WireEnvelope {
  id: string;
  version: number;
  seq: number;
  deleted: boolean;
  ciphertext: string;
}

export class SyncHttpError extends Error {
  constructor(readonly status: number) {
    super(`sync request failed: ${status}`);
    this.name = "SyncHttpError";
  }
}

const fromWire = (r: WireEnvelope): RemoteEnvelope => ({
  id: r.id,
  version: r.version,
  seq: r.seq,
  deleted: r.deleted,
  ciphertext: fromBase64url(r.ciphertext),
});

/**
 * No answer within the limit is a failed run (`NoAnswer`), shown as offline and retried on the
 * next trigger, instead of "Syncing…" for as long as a hanging network holds it (ADR-0132 §6).
 */
export function httpTransport(
  householdId: string,
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): Transport {
  const url = `/api/households/${encodeURIComponent(householdId)}/records`;
  const pull = fetchWithin(STARTUP_LIMIT_MS, fetcher);
  const push = fetchWithin(PUSH_LIMIT_MS, fetcher);
  const call = async <T>(input: string, init?: RequestInit): Promise<T> => {
    const limited = init?.method === "POST" ? push : pull;
    const res = await limited(input, { credentials: "same-origin", ...init });
    if (!res.ok) throw new SyncHttpError(res.status);
    return (await res.json()) as T;
  };
  return {
    async pull(since) {
      const body = await call<{
        records: WireEnvelope[];
        restoredSeq: number;
      }>(`${url}?since=${since}`);
      return {
        records: body.records.map(fromWire),
        restoredSeq: body.restoredSeq,
      };
    },
    async push(records) {
      const body = await call<{
        applied: { id: string; version: number; seq: number }[];
        conflicts: WireEnvelope[];
      }>(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          records: records.map((r) => ({
            id: r.id,
            version: r.version,
            deleted: r.deleted,
            ciphertext: toBase64url(r.ciphertext),
            ...(r.base === undefined ? {} : { base: r.base }),
          })),
        }),
      });
      return {
        applied: body.applied.map(({ id, version, seq }) => ({
          id,
          version,
          seq,
        })),
        conflicts: body.conflicts.map(fromWire),
      };
    },
  };
}
