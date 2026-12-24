import { describe, expect, it, vi } from "vitest";
import {
  cacheName,
  cacheRule,
  NETWORK_LIMIT_MS,
  type RequestFacts,
  serviceWorkerSource,
} from "./service-worker";

const ORIGIN = "https://nwt.example.ts.net";
const get = (
  path: string,
  extra: Partial<RequestFacts> = {},
): RequestFacts => ({
  url: path.startsWith("http") ? path : ORIGIN + path,
  method: "GET",
  mode: "cors",
  rsc: false,
  ...extra,
});

describe("cacheRule", () => {
  it("keeps pages, hashed scripts and public files", () => {
    expect(cacheRule(get("/accounts", { mode: "navigate" }), ORIGIN)).toBe(
      "page",
    );
    expect(cacheRule(get("/_next/static/chunks/a1b2.js"), ORIGIN)).toBe(
      "static",
    );
    expect(cacheRule(get("/manifest.webmanifest"), ORIGIN)).toBe("public");
    expect(cacheRule(get("/icons/icon-192.png"), ORIGIN)).toBe("public");
  });

  it("never touches an API answer, even a navigation to one", () => {
    for (const path of [
      "/api/households",
      "/api/identity/vault",
      "/api/auth/get-session",
      "/api/prices/amfi",
      "/api",
    ]) {
      expect(cacheRule(get(path), ORIGIN)).toBe("skip");
      expect(cacheRule(get(path, { mode: "navigate" }), ORIGIN)).toBe("skip");
    }
  });

  it("skips other origins, writes, router data, its own script and Next internals", () => {
    expect(cacheRule(get("https://cdn.example.com/x.js"), ORIGIN)).toBe("skip");
    expect(cacheRule(get("/", { method: "POST" }), ORIGIN)).toBe("skip");
    expect(cacheRule(get("/accounts?_rsc=1", { rsc: true }), ORIGIN)).toBe(
      "skip",
    );
    expect(cacheRule(get("/sw.js"), ORIGIN)).toBe("skip");
    expect(cacheRule(get("/_next/image?url=x"), ORIGIN)).toBe("skip");
    expect(cacheRule(get("not a url"), ORIGIN)).toBe("skip");
  });

  it("is not fooled by a look-alike path", () => {
    expect(cacheRule(get("/apis"), ORIGIN)).toBe("public");
    expect(cacheRule(get(`${ORIGIN}.evil.com/`), ORIGIN)).toBe("skip");
  });
});

describe("serviceWorkerSource", () => {
  /** Runs the worker's source against a fake `self`, and returns its handlers. */
  function boot(
    build: string,
    fetcher: (req: unknown) => Promise<unknown> = () =>
      Promise.reject(new TypeError("Failed to fetch")),
  ) {
    const handlers: Record<string, (e: unknown) => void> = {};
    const self = {
      location: { origin: ORIGIN },
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        handlers[type] = fn;
      },
    };
    const kept = new Map<string, unknown>();
    const caches = {
      open: async () => ({
        match: async (req: { url: string }) => kept.get(req.url),
        put: async (req: { url: string }, res: unknown) => {
          kept.set(req.url, res);
        },
      }),
    };
    new Function("self", "caches", "fetch", serviceWorkerSource(build))(
      self,
      caches,
      fetcher,
    );
    return { handlers, kept };
  }

  const fetchEvent = (url: string, mode = "cors", method = "GET") => ({
    request: { url, method, mode, headers: new Headers() },
    respondWith: vi.fn(),
    waitUntil: vi.fn(),
  });

  it("names its cache after the build, so each deploy is a new worker", () => {
    expect(serviceWorkerSource("abc1234")).toContain(
      JSON.stringify(cacheName("abc1234")),
    );
    expect(serviceWorkerSource("abc1234")).not.toBe(
      serviceWorkerSource("def5678"),
    );
  });

  it("answers its own pages and leaves API requests to the network", async () => {
    const { handlers, kept } = boot("abc1234");
    const api = fetchEvent(`${ORIGIN}/api/households`);
    handlers.fetch?.(api);
    expect(api.respondWith).not.toHaveBeenCalled();

    // Offline with no copy: the browser's own offline error, nothing made up.
    const page = fetchEvent(`${ORIGIN}/insights`, "navigate");
    handlers.fetch?.(page);
    await expect(page.respondWith.mock.calls[0]?.[0]).rejects.toThrow(
      "Failed to fetch",
    );

    // Offline with a copy: the copy.
    kept.set(`${ORIGIN}/accounts`, "kept page");
    const again = fetchEvent(`${ORIGIN}/accounts`, "navigate");
    handlers.fetch?.(again);
    await expect(again.respondWith.mock.calls[0]?.[0]).resolves.toBe(
      "kept page",
    );
  });

  it("answers from the copy when the network hangs past the limit, then updates it", async () => {
    vi.useFakeTimers();
    try {
      let answer!: (r: unknown) => void;
      const copy = { ok: true, type: "basic" };
      const fresh = { ok: true, type: "basic", clone: () => copy };
      const { handlers, kept } = boot(
        "abc1234",
        () =>
          new Promise((r) => {
            answer = r;
          }),
      );
      kept.set(`${ORIGIN}/accounts`, "kept page");
      const page = fetchEvent(`${ORIGIN}/accounts`, "navigate");
      handlers.fetch?.(page);
      let got: unknown;
      page.respondWith.mock.calls[0]?.[0].then((r: unknown) => {
        got = r;
      });
      await vi.advanceTimersByTimeAsync(NETWORK_LIMIT_MS - 1);
      expect(got).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(got).toBe("kept page");

      answer(fresh);
      await vi.advanceTimersByTimeAsync(0);
      expect(kept.get(`${ORIGIN}/accounts`)).toBe(copy);
    } finally {
      vi.useRealTimers();
    }
  });

  it("with no copy, waits for a slow network instead of failing", async () => {
    vi.useFakeTimers();
    try {
      let answer!: (r: unknown) => void;
      const { handlers } = boot(
        "abc1234",
        () =>
          new Promise((r) => {
            answer = r;
          }),
      );
      const page = fetchEvent(`${ORIGIN}/goals`, "navigate");
      handlers.fetch?.(page);
      await vi.advanceTimersByTimeAsync(NETWORK_LIMIT_MS * 3);
      const fresh = { ok: true, type: "basic", clone: () => "fresh" };
      answer(fresh);
      await expect(page.respondWith.mock.calls[0]?.[0]).resolves.toBe(fresh);
    } finally {
      vi.useRealTimers();
    }
  });
});
