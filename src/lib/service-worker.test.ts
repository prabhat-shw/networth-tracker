import { describe, expect, it, vi } from "vitest";
import {
  cacheName,
  cacheRule,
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
  function boot(build: string) {
    const handlers: Record<string, (e: unknown) => void> = {};
    const self = {
      location: { origin: ORIGIN },
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        handlers[type] = fn;
      },
    };
    const kept = new Map<string, string>();
    const caches = {
      open: async () => ({
        match: async (req: { url: string }) => kept.get(req.url),
        put: async (req: { url: string }, res: string) => {
          kept.set(req.url, res);
        },
      }),
    };
    const offline = () => Promise.reject(new TypeError("Failed to fetch"));
    new Function("self", "caches", "fetch", serviceWorkerSource(build))(
      self,
      caches,
      offline,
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
});
