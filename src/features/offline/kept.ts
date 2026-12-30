/**
 * Falling back on the device copy when the server can't be reached (ADR-0132). A good answer
 * is kept; only an unreachable server reads the copy. Any other failure is the server's truth.
 */
import type { IdentityVault } from "@/crypto/vault";
import { decodeVault, encodeVault } from "@/crypto/wire";
import type {
  HouseholdApi,
  MyHouseholds,
} from "@/features/household/household-client";
import type { FirstRunApi } from "@/features/onboarding/first-run";
import {
  KNOWN_DOWN_LIMIT_MS,
  NoAnswer,
  STARTUP_LIMIT_MS,
  within,
} from "@/lib/time-limit";
import { type KeptStore, keptStore } from "./kept-store";

const SESSION = "session";

export interface KeptIdentity {
  userId: string;
  email: string;
}

const statusOf = (e: unknown): number | null => {
  if (typeof e !== "object" || e === null) return null;
  const s = (e as { status?: unknown }).status;
  if (typeof s === "number") return s;
  const m = /: (\d{3})$/.exec(String((e as { message?: unknown }).message));
  return m ? Number(m[1]) : null;
};

/**
 * No answer from our app: the fetch itself failed or ran out of time (`NoAnswer`, a
 * `TypeError`), or the proxy in front said the app is down (Tailscale Serve answers 502 then,
 * ADR-0129).
 */
export function isUnreachable(e: unknown): boolean {
  if (e instanceof TypeError) return true;
  const s = statusOf(e);
  return s === 502 || s === 503 || s === 504;
}

/** The server answered, and its answer is "not signed in". */
export function isSignedOut(error: unknown): boolean {
  return error == null || statusOf(error) === 401;
}

/**
 * Set when a call found the server unreachable, cleared by its next answer (#368). Lives as
 * long as the page: a screen change keeps it, a reload starts over.
 */
let knownDown = false;

/** For tests: forget what earlier calls learned about the server. */
export function forgetReachability(): void {
  knownDown = false;
}

/**
 * Asks the server and keeps its answer, or reads the copy when the server can't be reached.
 * `save` gives the form to keep; `undefined` means the answer is "nothing", and drops the copy.
 * No answer within `STARTUP_LIMIT_MS` counts as unreachable when there is a copy to read; the
 * late answer, if it comes, still becomes the copy. With no copy, it waits for the answer.
 * Once a call found the server unreachable, the limit is `KNOWN_DOWN_LIMIT_MS` until it answers.
 */
async function keep<T>(
  store: KeptStore,
  key: string,
  ask: () => Promise<T>,
  read: (kept: unknown) => T,
  save: (answer: T) => unknown = (answer) => answer,
): Promise<T> {
  const asked = Promise.resolve()
    .then(ask)
    .then(async (answer) => {
      const form = save(answer);
      await (form === undefined
        ? store.delete(key)
        : store.set(key, form)
      ).catch(() => {});
      return answer;
    });
  // Any answer, even a refusal, means the server is there.
  asked.then(
    () => {
      knownDown = false;
    },
    (e) => {
      knownDown = isUnreachable(e);
    },
  );
  const limit = knownDown ? KNOWN_DOWN_LIMIT_MS : STARTUP_LIMIT_MS;
  try {
    return await within(limit, asked);
  } catch (e) {
    if (!isUnreachable(e)) throw e;
    knownDown = true;
    const kept = await store.get(key).catch(() => undefined);
    if (kept === undefined) {
      if (e instanceof NoAnswer) return asked;
      throw e;
    }
    asked.catch(() => {});
    return read(kept);
  }
}

const isMyHouseholds = (x: unknown): x is MyHouseholds =>
  typeof x === "object" &&
  x !== null &&
  Array.isArray((x as MyHouseholds).households) &&
  Array.isArray((x as MyHouseholds).invites);

function expect<T>(guard: (x: unknown) => x is T) {
  return (x: unknown): T => {
    if (!guard(x)) throw new TypeError("device copy: unexpected shape");
    return x;
  };
}

/** The vault, kept in the server's own wire form. A 404 (no vault yet) drops the copy. */
export function keptVault(
  userId: string,
  load: () => Promise<IdentityVault | null>,
  store: KeptStore = keptStore,
): () => Promise<IdentityVault | null> {
  return () =>
    keep(store, `${userId}:vault`, load, decodeVault, (vault) =>
      vault ? encodeVault(vault) : undefined,
    );
}

/** Wraps the household API: the household list and this member's wrap fall back offline. */
export function keptHouseholdApi(
  userId: string,
  api: HouseholdApi,
  store: KeptStore = keptStore,
): HouseholdApi {
  return {
    myHouseholds: () =>
      keep(
        store,
        `${userId}:households`,
        () => api.myHouseholds(),
        expect(isMyHouseholds),
      ),
    myWrap: (householdId) =>
      keep(
        store,
        `${userId}:wrap:${householdId}`,
        () => api.myWrap(householdId),
        expect((x): x is string => typeof x === "string"),
      ),
    decline: (householdId) => api.decline(householdId),
    async refreshCopy(householdId) {
      // Through the same keep(): a good answer is stored, an unreachable server changes nothing.
      // Best effort, so it never fails: the key is already loaded either way.
      await this.myHouseholds().catch(() => {});
      await this.myWrap(householdId).catch(() => {});
    },
  };
}

/** Wraps vault uploads: every vault the server accepted becomes the copy. */
export function keptFirstRunApi(
  userId: string,
  api: FirstRunApi,
  store: KeptStore = keptStore,
  encode: (vault: IdentityVault) => unknown = encodeVault,
): FirstRunApi {
  return {
    ...api,
    async putVault(vault) {
      await api.putVault(vault);
      await store.set(`${userId}:vault`, encode(vault)).catch(() => {});
    },
  };
}

export async function keepIdentity(
  who: KeptIdentity,
  store: KeptStore = keptStore,
): Promise<void> {
  await store.set(SESSION, { userId: who.userId, email: who.email });
}

export async function keptIdentity(
  store: KeptStore = keptStore,
): Promise<KeptIdentity | null> {
  const v = (await store.get(SESSION).catch(() => null)) as
    | Partial<KeptIdentity>
    | null
    | undefined;
  return typeof v?.userId === "string" && typeof v.email === "string"
    ? { userId: v.userId, email: v.email }
    : null;
}

/** Deletes the device copy: at sign-out, and when the server says nobody is signed in. */
export async function forgetKept(store: KeptStore = keptStore): Promise<void> {
  const who = await keptIdentity(store);
  if (who) await store.clearUser(who.userId);
  await store.delete(SESSION);
}
