/** Browser side of the signed-in devices (ADR-0128). Every call throws unless it worked. */
export interface SignedInDevice {
  id: string;
  userAgent: string | null;
  signedInAt: string;
  lastSeenAt: string;
  current: boolean;
}

export interface SessionsApi {
  list(): Promise<SignedInDevice[]>;
  end(id: string): Promise<void>;
}

async function ok(res: Response): Promise<Response> {
  if (!res.ok) throw new Error(`sessions: ${res.status}`);
  return res;
}

const URL = "/api/identity/sessions";
const json = (method: string, body: object) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const httpSessionsApi: SessionsApi = {
  async list() {
    const res = await ok(await fetch(URL, { cache: "no-store" }));
    return (await res.json()).sessions;
  },
  async end(id) {
    await ok(await fetch(URL, json("DELETE", { id })));
  },
};

/**
 * Ends this browser's session. Not through `authClient`, which would show the sign-in screen at
 * once, before the gate has deleted what this device holds.
 */
export async function endThisSession(): Promise<void> {
  await ok(await fetch("/api/auth/sign-out", json("POST", {})));
}
