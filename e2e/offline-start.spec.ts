// Opening the app offline. #353, ADR-0131: after one visit the service worker serves the page
// and its scripts with the server unreachable; it keeps no API answer and no household data.
// #355, ADR-0132: the device copy of the session, vault and household key then unlocks it,
// and edits made offline reach the server once it is back.
import { expect, type Page, test } from "@playwright/test";
import { seal } from "./household";
import {
  appHeading,
  database,
  expectNoLeaks,
  firstRun,
  invite,
  newEmail,
  profiles,
  protectWithKit,
  signIn,
} from "./support";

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

  // Server unreachable: the page loads, and the device copy opens the app (ADR-0132).
  await page.context().setOffline(true);
  await page.reload();
  await expect(appHeading(page)).toBeVisible({ timeout: 30_000 });
  await page.goto("/settings");
  await expect(page.locator("main").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Email")).toHaveCount(0);
  await page.context().setOffline(false);
});

test("set up in one visit, offline: reopen, unlock with this device's key, edit; reconnect, synced", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const run = profiles(browser);
  const sql = database();
  const email = newEmail("offline-sync");
  const text = `written with the server off ${Date.now()}`;
  try {
    invite(email);
    const p = await run.open();
    // Set up in one visit, as on the owner's phone (#360): the installed app opens on sign-in,
    // through the worker, then nothing reloads until the connection is gone.
    await p.goto("/");
    await controlled(p);
    await signIn(p, email);
    await firstRun(p);
    // A way back in, or the server takes no pushes from this member (ADR-0040). The app's
    // own links, not goto: a reload would ask the server for the household key and keep it.
    await p.getByRole("link", { name: "Fix" }).click();
    await p.getByRole("button", { name: "Add a way back in" }).click();
    const words = await protectWithKit(p, "Add a way back in");
    await p.getByRole("link", { name: "← Home" }).click();
    await expect(appHeading(p)).toBeVisible({ timeout: 30_000 });

    await p.context().setOffline(true);
    await p.reload();
    await expect(appHeading(p)).toBeVisible({ timeout: 30_000 });
    await expect(p.getByLabel("Email")).toHaveCount(0);
    const written = await seal(p, text);
    await p.waitForTimeout(1_000);
    const before = await sql`
      select count(*)::int as n from records where id = ${written.id}`;
    expect(before[0].n).toBe(0);

    await p.context().setOffline(false);
    await expect
      .poll(
        async () =>
          (
            await sql`select count(*)::int as n from records where id = ${written.id}`
          )[0].n,
        { timeout: 30_000 },
      )
      .toBe(1);

    await expectNoLeaks(run, sql, [text, words.slice(0, 4).join(" ")]);
  } finally {
    await run.close();
    await sql.end();
  }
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
