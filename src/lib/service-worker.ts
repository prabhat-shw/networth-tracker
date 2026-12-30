/**
 * The service worker (ADR-0131): what it may cache, and its source. It loads the app's own page
 * and files offline and never touches an API answer, another origin or a non-GET request.
 */

/**
 * `router`: Next's page data for a screen change. Offline it is answered from the copy saved at
 * install (#368), so the screen changes inside the loaded page. `prefetch`: the router asking
 * ahead; never kept and never answered from a copy, it just fails fast offline.
 */
export type CacheRule =
  | "page"
  | "static"
  | "public"
  | "router"
  | "prefetch"
  | "skip";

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
  /** It asks ahead with `Next-Router-Prefetch` or `Next-Router-Segment-Prefetch`. */
  prefetch: boolean;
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
  if (req.rsc) return req.prefetch ? "prefetch" : "router";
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

/**
 * A build's router-data copies, one per screen (#368), apart from the pages: a page copy is
 * matched ignoring the query, and must never be found by a router request or the other way.
 */
export const routerCacheName = (build: string) => `nwt-router-${build}`;

/** The worker's whole source. `build` makes every deploy a new worker (ADR-0131 §5). */
export function serviceWorkerSource(build: string): string {
  return `// NetWorth service worker (ADR-0131). Build ${build}.
"use strict";
const CACHE = ${JSON.stringify(cacheName(build))};
const ROUTER = ${JSON.stringify(routerCacheName(build))};
const cacheRule = ${cacheRule.toString()};
const assetsIn = ${assetsIn.toString()};
const SCREENS = ${JSON.stringify(SCREENS)};

// Set when the network failed or hung, cleared by any answer from it (#368). While set, a kept
// copy answers at once instead of after the time limit. Lost when the browser stops the worker.
let down = false;

// Every screen and the files its page names, saved ahead (#365), and its router data (#368):
// the whole tree, asked without a router state, so it applies from any screen. \`?_rsc\` is the
// cache-busting value Next expects with no router headers; without it Next redirects, and a
// redirected copy would hand the router its own address in place of the one asked for (a
// goal's \`?id=\`). Best effort: a page that fails now is kept the next time it opens online;
// router data only here.
const saveScreens = async () => {
  const cache = await caches.open(CACHE);
  const router = await caches.open(ROUTER);
  const assets = new Set();
  for (const path of SCREENS) {
    try {
      const response = await fetch(path, { credentials: "same-origin" });
      if (!response.ok || response.type !== "basic" || response.redirected) continue;
      for (const asset of assetsIn(await response.clone().text())) assets.add(asset);
      await cache.put(path, response);
    } catch {}
    try {
      const data = await fetch(path + "?_rsc", {
        credentials: "same-origin",
        headers: { RSC: "1" },
      });
      const type = data.headers.get("content-type") ?? "";
      if (!data.ok || data.type !== "basic" || data.redirected) continue;
      if (!type.startsWith("text/x-component")) continue;
      await router.put(path, data);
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
        if (key !== CACHE && key !== ROUTER) await caches.delete(key);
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
// The network's answer, which also says whether it is reachable. Never rejects the caller's
// wait on its own: callers race it against the limit.
const network = (request) =>
  fetch(request).then(
    (response) => {
      down = false;
      return response;
    },
    (error) => {
      down = true;
      throw error;
    },
  );

// Resolves "late" after the time limit, or at once while the network is known to be down.
const limit = () => {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, down ? 0 : ${NETWORK_LIMIT_MS}, "late");
  });
  return { late, clear: () => clearTimeout(timer) };
};

const networkFirst = async (event) => {
  const fresh = network(event.request).then((response) => {
    event.waitUntil(keep(event.request, response.clone()));
    return response;
  });
  event.waitUntil(fresh.catch(() => {}));
  const copy = () =>
    caches
      .open(CACHE)
      .then((cache) => cache.match(event.request, { ignoreSearch: true }));
  const { late, clear } = limit();
  try {
    const first = await Promise.race([fresh, late]);
    if (first !== "late") return first;
    down = true;
    const kept = await copy();
    return kept ?? (await fresh);
  } catch (error) {
    const kept = await copy();
    if (kept) return kept;
    throw error;
  } finally {
    clear();
  }
};

// Router data for a screen change (#368). A request that fails, or gets no answer in time, gets
// the screen's copy from install, so the screen changes inside the loaded page and the key in
// memory stays; with no copy, a quick network error, so the router does a full load (#365).
// A prefetch never gets a copy. Live answers are never kept: they depend on the router state.
const router = async (event, prefetch) => {
  const fresh = network(event.request);
  event.waitUntil(fresh.catch(() => {}));
  const copy = async () => {
    if (prefetch) return Response.error();
    const path = new URL(event.request.url).pathname;
    const cache = await caches.open(ROUTER);
    return (await cache.match(path, { ignoreVary: true })) ?? Response.error();
  };
  const { late, clear } = limit();
  try {
    const first = await Promise.race([fresh, late]);
    if (first !== "late") return first;
    down = true;
    return await copy();
  } catch {
    return await copy();
  } finally {
    clear();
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
    {
      url: req.url,
      method: req.method,
      mode: req.mode,
      rsc: req.headers.has("RSC"),
      prefetch:
        req.headers.has("Next-Router-Prefetch") ||
        req.headers.has("Next-Router-Segment-Prefetch"),
    },
    self.location.origin,
  );
  if (rule === "skip") return;
  if (rule === "static") event.respondWith(cacheFirst(event));
  else if (rule === "router" || rule === "prefetch")
    event.respondWith(router(event, rule === "prefetch"));
  else event.respondWith(networkFirst(event));
});
`;
}
