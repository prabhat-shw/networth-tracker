import { describe, expect, it, vi } from "vitest";
import {
  assetsIn,
  cacheName,
  cacheRule,
  NETWORK_LIMIT_MS,
  type RequestFacts,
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
    fetcher: (req: unknown) => Promise<unknown> = () =>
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
    const kept = new Map<string, unknown>();
    const caches = {
      open: async () => ({
        match: async (req: string | { url: string }) =>
          kept.get(typeof req === "string" ? req : req.url),
        put: async (req: string | { url: string }, res: unknown) => {
          kept.set(typeof req === "string" ? req : req.url, res);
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
    const { handlers, kept } = boot("abc1234", async (req) => {
      const path = String(req);
      asked.push(path);
      if (path === "/import") throw new TypeError("Failed to fetch");
      const res = new Response(path.startsWith("/_next/") ? "x" : page(path));
      // Same origin, as a real fetch from the worker would be.
      return Object.defineProperty(res, "type", { value: "basic" });
    });
    const waits: Promise<unknown>[] = [];
    handlers.install?.({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);

    for (const path of SCREENS.filter((p) => p !== "/import"))
      expect(kept.has(path), path).toBe(true);
    // A screen that fails is skipped; the rest still install.
    expect(kept.has("/import")).toBe(false);
    expect(kept.has("/_next/static/css/app.css")).toBe(true);
    expect(kept.has("/_next/static/chunks/9.js")).toBe(true); // "/accounts"
    // Each file once, and nothing outside this origin's pages and hashed files.
    expect(asked.filter((p) => p === "/_next/static/css/app.css")).toHaveLength(
      1,
    );
    expect(asked.every((p) => p.startsWith("/"))).toBe(true);
    expect(asked.some((p) => p.startsWith("/api"))).toBe(false);
  });

  it("answers a router request that hangs with a quick network error, and keeps nothing", async () => {
    vi.useFakeTimers();
    try {
      const { handlers, kept } = boot("abc1234", () => new Promise(() => {}));
      const req = fetchEvent(
        `${ORIGIN}/accounts?_rsc=1`,
        "cors",
        "GET",
        new Headers({ RSC: "1" }),
      );
      handlers.fetch?.(req);
      let got: Response | undefined;
      req.respondWith.mock.calls[0]?.[0].then((r: Response) => {
        got = r;
      });
      await vi.advanceTimersByTimeAsync(NETWORK_LIMIT_MS);
      expect(got?.type).toBe("error");
      expect(kept.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers a router request that fails at once with a network error too", async () => {
    const { handlers } = boot("abc1234");
    const req = fetchEvent(
      `${ORIGIN}/goals?_rsc=1`,
      "cors",
      "GET",
      new Headers({ RSC: "1" }),
    );
    handlers.fetch?.(req);
    const got: Response = await req.respondWith.mock.calls[0]?.[0];
    expect(got.type).toBe("error");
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
