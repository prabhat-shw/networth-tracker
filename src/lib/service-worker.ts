/**
 * The service worker (ADR-0131): what it may cache, and its source. It loads the app's own page
 * and files offline and never touches an API answer, another origin or a non-GET request.
 */

/** `router`: Next's page data, passed to the network with a time limit and never kept. */
export type CacheRule = "page" | "static" | "public" | "router" | "skip";

/**
 * Every screen, saved when the worker installs (#365) so one never opened online still opens
 * offline. A goal's id rides in the query (`/goals/view?id=`), so one copy serves every goal.
 */
export const SCREENS = [
  "/",
  "/accounts",
  "/goals",
  "/goals/view",
  "/insights",
  "/networth",
  "/import",
  "/settings",
  "/settings/succession",
] as const;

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
  if (req.method !== "GET") return "skip";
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
  if (req.rsc) return "router";
  if (req.mode === "navigate") return "page";
  if (path.startsWith("/_next/static/")) return "static";
  if (path.startsWith("/_next/")) return "skip";
  return "public";
}

/**
 * The hashed files a page names: its scripts, styles and fonts, in tags or in the router's
 * inline data. Self-contained, like `cacheRule`. Only this origin's `/_next/static/`.
 */
export function assetsIn(html: string): string[] {
  // Not after a host or path: another origin's `/_next/static/` is not ours.
  const found =
    html.match(/(?<![\w./:-])\/_next\/static\/[^"'\\\s)<>,;]+/g) ?? [];
  return [...new Set(found)].filter((path) => !path.endsWith("/"));
}

/** How long a page, public file or router request waits for the network before the kept copy answers. */
export const NETWORK_LIMIT_MS = 3_000;

/** The name of a build's cache; anything else is deleted when that build's worker takes over. */
export const cacheName = (build: string) => `nwt-app-${build}`;

/** The worker's whole source. `build` makes every deploy a new worker (ADR-0131 §5). */
export function serviceWorkerSource(build: string): string {
  return `// NetWorth service worker (ADR-0131). Build ${build}.
"use strict";
const CACHE = ${JSON.stringify(cacheName(build))};
const cacheRule = ${cacheRule.toString()};
const assetsIn = ${assetsIn.toString()};
const SCREENS = ${JSON.stringify(SCREENS)};

// Every screen and the files its page names, saved ahead (#365). Best effort: a screen that
// fails now is kept the next time it opens online.
const saveScreens = async () => {
  const cache = await caches.open(CACHE);
  const assets = new Set();
  for (const path of SCREENS) {
    try {
      const response = await fetch(path, { credentials: "same-origin" });
      if (!response.ok || response.type !== "basic" || response.redirected) continue;
      for (const asset of assetsIn(await response.clone().text())) assets.add(asset);
      await cache.put(path, response);
    } catch {}
  }
  for (const asset of assets) {
    try {
      if (await cache.match(asset)) continue;
      const response = await fetch(asset);
      if (response.ok && response.type === "basic") await cache.put(asset, response);
    } catch {}
  }
};

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(saveScreens());
});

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

// Router data is never kept. A request that fails, or gets no answer in time, is a quick
// network error, so the router falls back to a full load that the worker answers (#365).
const router = async (event) => {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, ${NETWORK_LIMIT_MS}, "late");
  });
  try {
    const first = await Promise.race([fetch(event.request), late]);
    return first === "late" ? Response.error() : first;
  } catch {
    return Response.error();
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
  else if (rule === "router") event.respondWith(router(event));
  else event.respondWith(networkFirst(event));
});
`;
}
