import { afterEach, describe, expect, it, vi } from "vitest";
import type { IdentityVault } from "@/crypto/vault";
import type { HouseholdApi } from "@/features/household/household-client";
import type { FirstRunApi } from "@/features/onboarding/first-run";
import {
  KNOWN_DOWN_LIMIT_MS,
  NoAnswer,
  STARTUP_LIMIT_MS,
} from "@/lib/time-limit";
import {
  forgetKept,
  forgetReachability,
  isUnreachable,
  keepIdentity,
  keptFirstRunApi,
  keptHouseholdApi,
  keptIdentity,
} from "./kept";
import { chooseIdentity, type LiveSession } from "./kept-session";
import { memoryKeptStore } from "./kept-store";

const offline = () => Promise.reject(new TypeError("Failed to fetch"));

// What a call learns about the server lasts for the page (#368): start each test afresh.
afterEach(() => forgetReachability());
const status = (n: number) => () => Promise.reject(new Error(`members: ${n}`));

function api(over: Partial<HouseholdApi> = {}): HouseholdApi {
  return {
    myHouseholds: async () => ({ households: [{ id: "h1" }], invites: [] }),
    myWrap: async () => "wrapped-hdk",
    decline: async () => {},
    ...over,
  };
}

describe("isUnreachable", () => {
  it("is a failed fetch or a proxy saying the app is down", () => {
    expect(isUnreachable(new TypeError("Failed to fetch"))).toBe(true);
    expect(isUnreachable(new NoAnswer(4_000))).toBe(true);
    for (const n of [502, 503, 504]) {
      expect(isUnreachable(new Error(`vault: ${n}`))).toBe(true);
      expect(isUnreachable({ status: n, statusText: "" })).toBe(true);
    }
  });

  it("is not any answer from the app itself", () => {
    for (const n of [400, 401, 403, 404, 500])
      expect(isUnreachable(new Error(`vault: ${n}`)), String(n)).toBe(false);
    expect(isUnreachable(new Error("no wrap"))).toBe(false);
    expect(isUnreachable(null)).toBe(false);
  });
});

describe("keptHouseholdApi", () => {
  it("keeps good answers and reads them only when the server is unreachable", async () => {
    const store = memoryKeptStore();
    const online = keptHouseholdApi("u1", api(), store);
    await online.myHouseholds();
    await online.myWrap("h1");
    expect([...store.entries.keys()].sort()).toEqual([
      "u1:households",
      "u1:wrap:h1",
    ]);

    const down = keptHouseholdApi(
      "u1",
      api({ myHouseholds: offline, myWrap: status(502) }),
      store,
    );
    expect(await down.myHouseholds()).toEqual({
      households: [{ id: "h1" }],
      invites: [],
    });
    expect(await down.myWrap("h1")).toBe("wrapped-hdk");
  });

  it("passes the server's own answers on, and never reads another user's copy", async () => {
    const store = memoryKeptStore();
    await keptHouseholdApi("u1", api(), store).myWrap("h1");
    const refused = keptHouseholdApi("u1", api({ myWrap: status(404) }), store);
    await expect(refused.myWrap("h1")).rejects.toThrow("members: 404");
    const other = keptHouseholdApi("u2", api({ myWrap: offline }), store);
    await expect(other.myWrap("h1")).rejects.toThrow(TypeError);
  });

  it("refuses a copy of the wrong shape", async () => {
    const store = memoryKeptStore();
    store.entries.set("u1:households", { households: "x" });
    const down = keptHouseholdApi("u1", api({ myHouseholds: offline }), store);
    await expect(down.myHouseholds()).rejects.toThrow("unexpected shape");
  });
});

describe("a server that never answers (#364)", () => {
  afterEach(() => vi.useRealTimers());
  const late = <T>() => {
    let answer!: (v: T) => void;
    const p = new Promise<T>((r) => {
      answer = r;
    });
    return { ask: () => p, answer };
  };

  it("reads the copy once the limit passes, and a late answer still becomes the copy", async () => {
    vi.useFakeTimers();
    const store = memoryKeptStore();
    store.entries.set("u1:wrap:h1", "older-wrap");
    const wrap = late<string>();
    const out = keptHouseholdApi("u1", api({ myWrap: wrap.ask }), store).myWrap(
      "h1",
    );
    await vi.advanceTimersByTimeAsync(STARTUP_LIMIT_MS);
    expect(await out).toBe("older-wrap");
    wrap.answer("newer-wrap");
    await vi.advanceTimersByTimeAsync(0);
    expect(store.entries.get("u1:wrap:h1")).toBe("newer-wrap");
  });

  it("with no copy, waits for the answer instead of failing", async () => {
    vi.useFakeTimers();
    const store = memoryKeptStore();
    const wrap = late<string>();
    let got: string | undefined;
    keptHouseholdApi("u1", api({ myWrap: wrap.ask }), store)
      .myWrap("h1")
      .then((w) => {
        got = w;
      });
    await vi.advanceTimersByTimeAsync(STARTUP_LIMIT_MS * 3);
    expect(got).toBeUndefined();
    wrap.answer("wrapped-hdk");
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toBe("wrapped-hdk");
  });

  it("once a call found it unreachable, the next read the copy quickly, until it answers (#368)", async () => {
    vi.useFakeTimers();
    const store = memoryKeptStore();
    store.entries.set("u1:wrap:h1", "kept-wrap");
    let online = false;
    const kept = keptHouseholdApi(
      "u1",
      api({
        myWrap: () =>
          online ? Promise.resolve("fresh-wrap") : new Promise(() => {}),
      }),
      store,
    );
    const timed = async () => {
      let got: string | undefined;
      kept.myWrap("h1").then((w) => {
        got = w;
      });
      return {
        after: async (ms: number) => {
          await vi.advanceTimersByTimeAsync(ms);
          return got;
        },
      };
    };

    // The first learns it the slow way.
    const first = await timed();
    expect(await first.after(KNOWN_DOWN_LIMIT_MS)).toBeUndefined();
    expect(await first.after(STARTUP_LIMIT_MS)).toBe("kept-wrap");
    // The next (a screen change) doesn't wait the full limit again.
    const second = await timed();
    expect(await second.after(KNOWN_DOWN_LIMIT_MS)).toBe("kept-wrap");

    // Back: the answer wins within the short limit, and the full limit returns.
    online = true;
    const third = await timed();
    expect(await third.after(0)).toBe("fresh-wrap");
    online = false;
    const fourth = await timed();
    expect(await fourth.after(KNOWN_DOWN_LIMIT_MS)).toBeUndefined();
    expect(await fourth.after(STARTUP_LIMIT_MS)).toBe("fresh-wrap");
  });
});

describe("keeping the copy current (#360)", () => {
  it("refreshCopy keeps the list and the wrap when the key was never fetched", async () => {
    const store = memoryKeptStore();
    await keptHouseholdApi("u1", api(), store).refreshCopy?.("h1");
    expect(store.entries.get("u1:households")).toEqual({
      households: [{ id: "h1" }],
      invites: [],
    });
    expect(store.entries.get("u1:wrap:h1")).toBe("wrapped-hdk");
  });

  it("refreshCopy offline leaves the copy as it was", async () => {
    const store = memoryKeptStore();
    store.entries.set("u1:wrap:h1", "older-wrap");
    const down = api({ myHouseholds: offline, myWrap: offline });
    await keptHouseholdApi("u1", down, store).refreshCopy?.("h1");
    expect(store.entries.get("u1:wrap:h1")).toBe("older-wrap");
  });

  it("every vault the server accepts becomes the copy, and a refused one doesn't", async () => {
    const store = memoryKeptStore();
    const accepted: IdentityVault[] = [];
    const http: FirstRunApi = {
      putVault: async (v) => {
        accepted.push(v);
      },
      myHouseholds: async () => ({ households: [], invited: false }),
      createHousehold: async () => {},
    };
    const vault = { stand: "in" } as unknown as IdentityVault;
    const encode = (v: IdentityVault) => ({ wire: v });
    await keptFirstRunApi("u1", http, store, encode).putVault(vault);
    expect(accepted).toEqual([vault]);
    expect(store.entries.get("u1:vault")).toEqual({ wire: vault });

    const refusing = { ...http, putVault: status(409) };
    await expect(
      keptFirstRunApi("u1", refusing, store, () => "newer").putVault(vault),
    ).rejects.toThrow("409");
    expect(store.entries.get("u1:vault")).toEqual({ wire: vault });
  });
});

describe("forgetKept", () => {
  it("deletes the signed-in identity and every entry of that user only", async () => {
    const store = memoryKeptStore();
    await keepIdentity({ userId: "u1", email: "a@example.test" }, store);
    store.entries.set("u1:vault", {});
    store.entries.set("u1:wrap:h1", "w");
    store.entries.set("u10:vault", {});
    await forgetKept(store);
    expect(await keptIdentity(store)).toBeNull();
    expect([...store.entries.keys()]).toEqual(["u10:vault"]);
  });
});

describe("chooseIdentity", () => {
  const user = { id: "u1", email: "a@example.test" };
  const kept = { userId: "u1", email: "a@example.test" };
  const live = (over: Partial<LiveSession>): LiveSession => ({
    data: null,
    error: null,
    isPending: false,
    ...over,
  });

  it("takes the server's session when it has one", () => {
    expect(chooseIdentity(live({ data: { user } }), null)).toEqual({
      pending: false,
      userId: "u1",
      email: "a@example.test",
    });
  });

  it("uses the copy only while the server can't be reached", () => {
    const down = live({ error: new TypeError("Failed to fetch") });
    expect(chooseIdentity(down, undefined).pending).toBe(true);
    expect(chooseIdentity(down, kept).userId).toBe("u1");
    expect(chooseIdentity(down, null)).toMatchObject({
      pending: false,
      userId: null,
    });
    expect(chooseIdentity(live({ error: { status: 502 } }), kept).userId).toBe(
      "u1",
    );
  });

  it("lets the server's 'nobody' win over the copy", () => {
    expect(chooseIdentity(live({}), kept).userId).toBeNull();
    expect(
      chooseIdentity(live({ error: { status: 401 } }), kept).userId,
    ).toBeNull();
  });

  it("keeps the copy through a refetch", () => {
    expect(chooseIdentity(live({ isPending: true }), kept)).toMatchObject({
      pending: false,
      userId: "u1",
    });
  });
});
