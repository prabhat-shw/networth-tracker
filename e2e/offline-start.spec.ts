// Opening the app offline. #353, ADR-0131: after one visit the service worker serves the page
// and its scripts with the server unreachable; it keeps no API answer and no household data.
// #355, ADR-0132: the device copy of the session, vault and household key then unlocks it,
// and edits made offline reach the server once it is back. #364: a network that hangs instead
// of failing (a VPN left connected) gets time limits, not a wait for every hang.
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

test("a network that hangs instead of failing: reopen within the time limits, edit; answers again, synced", async ({
  browser,
}) => {
  // #364: a phone in airplane mode with Tailscale still connected. Requests don't fail, they
  // never answer, so every step used to wait for its own hang (ADR-0131 §3, ADR-0132 §2).
  test.setTimeout(240_000);
  const run = profiles(browser);
  const sql = database();
  const email = newEmail("offline-hang");
  const text = `written into a hanging network ${Date.now()}`;
  try {
    invite(email);
    const p = await run.open();
    await p.goto("/");
    await controlled(p);
    await signIn(p, email);
    await firstRun(p);
    await p.getByRole("link", { name: "Fix" }).click();
    await p.getByRole("button", { name: "Add a way back in" }).click();
    await protectWithKit(p, "Add a way back in");
    await p.getByRole("link", { name: "← Home" }).click();
    await expect(appHeading(p)).toBeVisible({ timeout: 30_000 });
    // Once online through the worker, so the copy of the page holds this build.
    await p.reload();
    await expect(appHeading(p)).toBeVisible({ timeout: 30_000 });

    // Every request, the worker's included, is held and never answered.
    await p.context().route("**/*", () => {});
    const started = Date.now();
    await p.reload({ waitUntil: "commit", timeout: 30_000 });
    await expect(appHeading(p)).toBeVisible({ timeout: 30_000 });
    // Page 3 s, session 4 s, then vault and household key 4 s each at most: well under 20 s.
    expect(Date.now() - started).toBeLessThan(20_000);
    await expect(p.getByLabel("Email")).toHaveCount(0);
    await expect(p.getByText("Syncing…")).toHaveCount(0, { timeout: 15_000 });

    const written = await seal(p, text);
    await p.context().unrouteAll({ behavior: "ignoreErrors" });
    // A push held by the route gives up at its own limit; the next trigger then goes out.
    await expect
      .poll(
        async () => {
          await p.evaluate(() => window.dispatchEvent(new Event("online")));
          return (
            await sql`select count(*)::int as n from records where id = ${written.id}`
          )[0].n;
        },
        { timeout: 60_000 },
      )
      .toBe(1);
  } finally {
    await run.close();
    await sql.end();
  }
});

test("a screen never opened online opens offline, through a hanging network, and an edit there syncs", async ({
  browser,
}) => {
  // #365: every screen is saved when the worker installs, and a router request that gets no
  // answer fails fast, so the router falls back to a full load the worker answers.
  test.setTimeout(240_000);
  const run = profiles(browser);
  const sql = database();
  const email = newEmail("offline-screens");
  const name = `Kept bank ${Date.now()}`;
  try {
    invite(email);
    const p = await run.open();
    await p.goto("/");
    await controlled(p);
    await signIn(p, email);
    await firstRun(p);
    await p.getByRole("link", { name: "Fix" }).click();
    await p.getByRole("button", { name: "Add a way back in" }).click();
    await protectWithKit(p, "Add a way back in");
    await p.getByRole("link", { name: "← Home" }).click();
    await expect(appHeading(p)).toBeVisible({ timeout: 30_000 });

    // An account, added on Home: Accounts itself is never opened online.
    await p.getByRole("button", { name: "Add your first account" }).click();
    const form = p.getByRole("dialog");
    await form.getByRole("button", { name: "Cash & Bank" }).click();
    await form
      .getByRole("button", { name: "Bank account", exact: true })
      .click();
    await form.getByLabel("Name").fill(name);
    await form.getByLabel("Current value ₹").fill("50000");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form).toBeHidden();

    const [{ householdId }] = await sql<{ householdId: string }[]>`
      select m.household_id as "householdId" from household_members m
      join "user" u on u.id = m.member_id where u.email = ${email}`;
    const versions = async () =>
      (
        await sql<{ v: number }[]>`
          select coalesce(sum(version), 0)::int as v from records
          where household_id = ${householdId}`
      )[0].v;
    await expect.poll(versions, { timeout: 30_000 }).toBeGreaterThan(0);
    const before = await versions();

    // The worker saved every screen when it installed, without them being opened.
    await expect
      .poll(
        () =>
          p.evaluate(async () => {
            const keys = await caches.keys();
            const cache = await caches.open(keys[0] ?? "none");
            return Boolean(await cache.match("/accounts"));
          }),
        { timeout: 30_000 },
      )
      .toBe(true);
    expect(
      (await cached(p)).map((e) => e.path).filter((x) => x.startsWith("/api")),
    ).toEqual([]);

    // Every request held, as with Tailscale connected in airplane mode.
    await p.context().route("**/*", () => {});
    await p.getByRole("link", { name: "Accounts", exact: true }).click();
    const row = p.getByRole("button", { name, exact: true });
    await expect(row).toBeVisible({ timeout: 30_000 });
    expect(new URL(p.url()).pathname).toBe("/accounts");
    await expect(p.getByLabel("Email")).toHaveCount(0);

    await row.click();
    const edit = p.getByRole("dialog");
    await edit.getByLabel("Current value ₹").fill("60000");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await expect(edit).toBeHidden();
    expect(await versions()).toBe(before);

    await p.context().unrouteAll({ behavior: "ignoreErrors" });
    await expect
      .poll(
        async () => {
          await p.evaluate(() => window.dispatchEvent(new Event("online")));
          return versions();
        },
        { timeout: 60_000 },
      )
      .toBeGreaterThan(before);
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
