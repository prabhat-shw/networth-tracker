import { describe, expect, it, vi } from "vitest";
import {
  assetsIn,
  cacheName,
  cacheRule,
  NETWORK_LIMIT_MS,
  type RequestFacts,
  routerCacheName,
  SCREENS,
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
  prefetch: false,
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

  it("passes router data on without keeping it, on this origin only", () => {
    expect(cacheRule(get("/accounts?_rsc=1", { rsc: true }), ORIGIN)).toBe(
      "router",
    );
    expect(cacheRule(get("/api/households", { rsc: true }), ORIGIN)).toBe(
      "skip",
    );
    expect(
      cacheRule(get("https://cdn.example.com/x", { rsc: true }), ORIGIN),
    ).toBe("skip");
    expect(
      cacheRule(get("/accounts", { rsc: true, method: "POST" }), ORIGIN),
    ).toBe("skip");
  });

  it("tells a prefetch apart from a screen change (#368)", () => {
    expect(
      cacheRule(get("/goals?_rsc=1", { rsc: true, prefetch: true }), ORIGIN),
    ).toBe("prefetch");
    expect(
      cacheRule(get("/api/households", { rsc: true, prefetch: true }), ORIGIN),
    ).toBe("skip");
  });

  it("skips other origins, writes, its own script and Next internals", () => {
    expect(cacheRule(get("https://cdn.example.com/x.js"), ORIGIN)).toBe("skip");
    expect(cacheRule(get("/", { method: "POST" }), ORIGIN)).toBe("skip");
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
    fetcher: (req: unknown, init?: RequestInit) => Promise<unknown> = () =>
      Promise.reject(new TypeError("Failed to fetch")),
  ) {
    const handlers: Record<string, (e: unknown) => void> = {};
    const self = {
      location: { origin: ORIGIN },
      skipWaiting: () => Promise.resolve(),
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        handlers[type] = fn;
      },
    };
    // One map per cache name: pages and router data must never be found in each other's.
    const stores = new Map<string, Map<string, unknown>>();
    const store = (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return stores.get(name) as Map<string, unknown>;
    };
    const kept = store(cacheName(build));
    const routerKept = store(routerCacheName(build));
    const caches = {
      open: async (name: string) => ({
        match: async (req: string | { url: string }) =>
          store(name).get(typeof req === "string" ? req : req.url),
        put: async (req: string | { url: string }, res: unknown) => {
          store(name).set(typeof req === "string" ? req : req.url, res);
        },
      }),
    };
    new Function("self", "caches", "fetch", serviceWorkerSource(build))(
      self,
      caches,
      fetcher,
    );
    return { handlers, kept, routerKept };
  }

  const fetchEvent = (
    url: string,
    mode = "cors",
    method = "GET",
    headers = new Headers(),
  ) => ({
    request: { url, method, mode, headers },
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

  it("saves every screen at install, with the files each page names", async () => {
    const page = (path: string) =>
      `<script src="/_next/static/chunks/${path.length}.js"></script>` +
      `<link rel="stylesheet" href="/_next/static/css/app.css">`;
    const asked: string[] = [];
    const { handlers, kept, routerKept } = boot(
      "abc1234",
      async (req, init) => {
        const rsc = new Headers(init?.headers).get("RSC") === "1";
        asked.push(String(req));
        // Router data is asked with the empty cache-busting value, so Next doesn't redirect.
        if (rsc) expect(String(req)).toMatch(/\?_rsc$/);
        const path = String(req).replace(/\?_rsc$/, "");
        if (path === "/import") throw new TypeError("Failed to fetch");
        // The goal page's router data comes back as HTML: not router data, not kept.
        const flight = rsc && path !== "/goals/view";
        const res = new Response(
          flight ? "0:{}" : path.startsWith("/_next/") ? "x" : page(path),
          {
            headers: {
              "content-type": flight ? "text/x-component" : "text/html",
            },
          },
        );
        // Same origin, as a real fetch from the worker would be.
        Object.defineProperty(res, "url", { value: ORIGIN + path });
        return Object.defineProperty(res, "type", { value: "basic" });
      },
    );
    const waits: Promise<unknown>[] = [];
    handlers.install?.({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);

    for (const path of SCREENS.filter((p) => p !== "/import"))
      expect(kept.has(path), path).toBe(true);
    // A screen that fails is skipped; the rest still install.
    expect(kept.has("/import")).toBe(false);
    // And each screen's router data, in its own cache (#368).
    for (const path of SCREENS.filter(
      (p) => p !== "/import" && p !== "/goals/view",
    )) {
      const data = routerKept.get(path) as Response | undefined;
      expect(await data?.text(), path).toBe("0:{}");
    }
    expect(routerKept.has("/goals/view")).toBe(false);
    expect(routerKept.has("/import")).toBe(false);
    expect(kept.has("/_next/static/css/app.css")).toBe(true);
    expect(kept.has("/_next/static/chunks/9.js")).toBe(true); // "/accounts"
    // Each file once, and nothing outside this origin's pages and hashed files.
    expect(asked.filter((p) => p === "/_next/static/css/app.css")).toHaveLength(
      1,
    );
    expect(asked.every((p) => p.startsWith("/"))).toBe(true);
    expect(asked.some((p) => p.startsWith("/api"))).toBe(false);
  });

  const rscEvent = (path: string, prefetch = false) =>
    fetchEvent(
      `${ORIGIN}${path}`,
      "cors",
      "GET",
      new Headers(
        prefetch ? { RSC: "1", "Next-Router-Prefetch": "1" } : { RSC: "1" },
      ),
    );

  it("answers a router request that hangs with the screen's copy, and keeps nothing (#368)", async () => {
    vi.useFakeTimers();
    try {
      const { handlers, kept, routerKept } = boot(
        "abc1234",
        () => new Promise(() => {}),
      );
      routerKept.set("/accounts", "kept router data");
      const req = rscEvent("/accounts?_rsc=1");
      handlers.fetch?.(req);
      let got: unknown;
      req.respondWith.mock.calls[0]?.[0].then((r: unknown) => {
        got = r;
      });
      await vi.advanceTimersByTimeAsync(NETWORK_LIMIT_MS - 1);
      expect(got).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(got).toBe("kept router data");
      expect(kept.size).toBe(0);
      expect(routerKept.size).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("with no copy, or for a prefetch, a router request that fails is a quick network error", async () => {
    const { handlers, routerKept } = boot("abc1234");
    routerKept.set("/goals", "kept router data");
    for (const req of [
      rscEvent("/insights?_rsc=1"),
      rscEvent("/goals?_rsc=1", true),
    ]) {
      handlers.fetch?.(req);
      const got: Response = await req.respondWith.mock.calls[0]?.[0];
      expect(got.type).toBe("error");
    }
  });

  it("once the network is known down, answers at once; any answer from it ends that", async () => {
    vi.useFakeTimers();
    try {
      let online = false;
      const live = { ok: true, type: "basic", clone: () => "fresh copy" };
      const { handlers, kept, routerKept } = boot("abc1234", () =>
        online ? Promise.resolve(live) : new Promise(() => {}),
      );
      kept.set(`${ORIGIN}/goals`, "kept page");
      routerKept.set("/accounts", "kept router data");
      routerKept.set("/goals", "kept goals data");

      // The first request learns it the slow way.
      const first = rscEvent("/accounts?_rsc=1");
      handlers.fetch?.(first);
      await vi.advanceTimersByTimeAsync(NETWORK_LIMIT_MS);
      await expect(first.respondWith.mock.calls[0]?.[0]).resolves.toBe(
        "kept router data",
      );

      // Then screens and pages answer without waiting for the limit.
      const next = rscEvent("/goals?_rsc=1");
      handlers.fetch?.(next);
      const page = fetchEvent(`${ORIGIN}/goals`, "navigate");
      handlers.fetch?.(page);
      await vi.advanceTimersByTimeAsync(0);
      await expect(next.respondWith.mock.calls[0]?.[0]).resolves.toBe(
        "kept goals data",
      );
      await expect(page.respondWith.mock.calls[0]?.[0]).resolves.toBe(
        "kept page",
      );

      // The network answers: live data again, never kept.
      online = true;
      const back = rscEvent("/accounts?_rsc=1");
      handlers.fetch?.(back);
      await expect(back.respondWith.mock.calls[0]?.[0]).resolves.toBe(live);
      expect(routerKept.get("/accounts")).toBe("kept router data");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("assetsIn", () => {
  it("finds the hashed files in tags and in the router's inline data, once each", () => {
    const html =
      '<script src="/_next/static/chunks/a1.js" async=""></script>' +
      '<link rel="stylesheet" href="/_next/static/chunks/b2.css">' +
      '<script>self.__next_f.push([1,"0:[\\"/_next/static/chunks/c3.js\\",\\"/_next/static/chunks/a1.js\\"]"])</script>' +
      '<link rel="preload" href="/_next/static/media/font.woff2" as="font">' +
      '<script src="https://cdn.example.com/_next/static/x.js"></script>';
    expect(assetsIn(html).sort()).toEqual([
      "/_next/static/chunks/a1.js",
      "/_next/static/chunks/b2.css",
      "/_next/static/chunks/c3.js",
      "/_next/static/media/font.woff2",
    ]);
  });
});
