// Loading the app offline (#353, ADR-0131): after one visit the service worker serves the page
// and its scripts with the server unreachable. It keeps no API answer and no household data,
// and signing out deletes what it kept. Unlocking offline is #355.
import { expect, type Page, test } from "@playwright/test";
import { appHeading, firstRun, invite, newEmail, signIn } from "./support";

/** Every entry the worker kept: its path, and the body of anything that isn't a script. */
const cached = (page: Page) =>
  page.evaluate(async () => {
    const out: { path: string; body: string; csp: string | null }[] = [];
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const req of await cache.keys()) {
        const res = await cache.match(req);
        const path = new URL(req.url).pathname;
        out.push({
          path,
          body: path.startsWith("/_next/static/")
            ? ""
            : ((await res?.text()) ?? ""),
          csp: res?.headers.get("content-security-policy") ?? null,
        });
      }
    }
    return out;
  });

const controlled = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null);

test("after one visit the page loads offline, and the cache holds no household data", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = newEmail("offline");
  invite(email);

  await signIn(page, email);
  await firstRun(page);
  await expect(appHeading(page)).toBeVisible();
  await controlled(page);
  // The first page came before the worker; these pass through it and are kept.
  for (const path of ["/", "/accounts", "/settings", "/"]) {
    await page.goto(path);
    await expect(page.locator("main").first()).toBeVisible({
      timeout: 30_000,
    });
  }
  await expect(appHeading(page)).toBeVisible({ timeout: 30_000 });

  const kept = await cached(page);
  const paths = kept.map((e) => e.path);
  expect(paths).toEqual(expect.arrayContaining(["/", "/settings"]));
  expect(paths.some((p) => p.startsWith("/_next/static/"))).toBe(true);
  expect(paths.filter((p) => p.startsWith("/api"))).toEqual([]);
  for (const entry of kept) expect(entry.body, entry.path).not.toContain(email);
  // A kept page keeps the policy it came with, so its nonce still matches its scripts.
  expect(kept.find((e) => e.path === "/")?.csp).toContain("'nonce-");

  // Server unreachable: the page and its scripts still load. (The gate still asks the
  // server who is signed in, so it lands on sign-in until #355.)
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "NetWorth" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "NetWorth" })).toBeVisible({
    timeout: 30_000,
  });
  await page.context().setOffline(false);
});

test("a new build's worker takes over and drops the old build's cache", async ({
  page,
}) => {
  await page.goto("/");
  await controlled(page);
  await page.evaluate(async () => {
    const old = await caches.open("nwt-app-old-build");
    await old.put("/stale", new Response("old"));
    const reg = await navigator.serviceWorker.ready;
    // Same source here, so re-running activation stands in for a new deploy's worker.
    await reg.unregister();
  });
  await page.reload();
  await controlled(page);
  expect(await page.evaluate(() => caches.keys())).not.toContain(
    "nwt-app-old-build",
  );
});
