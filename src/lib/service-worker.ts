/**
 * The service worker (ADR-0131): what it may cache, and its source. It loads the app's own page
 * and files offline and never touches an API answer, another origin or a non-GET request.
 */

export type CacheRule = "page" | "static" | "public" | "skip";

export interface RequestFacts {
  url: string;
  method: string;
  mode: string;
  /** Next's client router asks for page data with an `RSC` header. */
  rsc: boolean;
}

/**
 * Self-contained on purpose: its source is copied into the worker as is, so it may use nothing
 * from outside its own body.
 */
export function cacheRule(req: RequestFacts, origin: string): CacheRule {
  if (req.method !== "GET" || req.rsc) return "skip";
  let url: URL;
  try {
    url = new URL(req.url);
  } catch {
    return "skip";
  }
  if (url.origin !== origin) return "skip";
  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/") || path === "/sw.js")
    return "skip";
  if (req.mode === "navigate") return "page";
  if (path.startsWith("/_next/static/")) return "static";
  if (path.startsWith("/_next/")) return "skip";
  return "public";
}

/** How long a page or public file waits for the network before the kept copy answers. */
export const NETWORK_LIMIT_MS = 3_000;

/** The name of a build's cache; anything else is deleted when that build's worker takes over. */
export const cacheName = (build: string) => `nwt-app-${build}`;

/** The worker's whole source. `build` makes every deploy a new worker (ADR-0131 §5). */
export function serviceWorkerSource(build: string): string {
  return `// NetWorth service worker (ADR-0131). Build ${build}.
"use strict";
const CACHE = ${JSON.stringify(cacheName(build))};
const cacheRule = ${cacheRule.toString()};

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

const keep = async (request, response) => {
  if (!response.ok || response.type !== "basic") return;
  const cache = await caches.open(CACHE);
  await cache.put(request, response);
};

// Network first, but a network that hangs (a VPN still up with no connection) gets
// ${NETWORK_LIMIT_MS} ms before the kept copy answers; the late answer still updates it.
const networkFirst = async (event) => {
  const fresh = fetch(event.request).then((response) => {
    event.waitUntil(keep(event.request, response.clone()));
    return response;
  });
  event.waitUntil(fresh.catch(() => {}));
  const copy = () =>
    caches
      .open(CACHE)
      .then((cache) => cache.match(event.request, { ignoreSearch: true }));
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, ${NETWORK_LIMIT_MS}, "late");
  });
  try {
    const first = await Promise.race([fresh, late]);
    if (first !== "late") return first;
    const kept = await copy();
    return kept ?? (await fresh);
  } catch (error) {
    const kept = await copy();
    if (kept) return kept;
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

const cacheFirst = async (event) => {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(event.request);
  if (kept) return kept;
  const response = await fetch(event.request);
  event.waitUntil(keep(event.request, response.clone()));
  return response;
};

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const rule = cacheRule(
    { url: req.url, method: req.method, mode: req.mode, rsc: req.headers.has("RSC") },
    self.location.origin,
  );
  if (rule === "skip") return;
  if (rule === "static") event.respondWith(cacheFirst(event));
  else event.respondWith(networkFirst(event));
});
`;
}
