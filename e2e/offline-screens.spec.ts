// Moving between screens offline (#368, ADR-0131 §9). With every request held, as on a phone in
// airplane mode with Tailscale connected, a screen change stays in the loaded page: the worker
// answers the router from each screen's copy, kept at install. So the key in memory stays (no
// unlock prompt), and once the network is known down a screen changes at once.
import { expect, type Page, test } from "@playwright/test";
import {
  appHeading,
  firstRun,
  invite,
  newEmail,
  profiles,
  protectWithKit,
  signIn,
} from "./support";

const controlled = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null);

/** Every router copy the worker kept: its path and body. */
const routerCopies = (page: Page) =>
  page.evaluate(async () => {
    const out: { path: string; body: string }[] = [];
    for (const key of await caches.keys()) {
      if (!key.startsWith("nwt-router-")) continue;
      const cache = await caches.open(key);
      for (const req of await cache.keys())
        out.push({
          path: new URL(req.url).pathname,
          body: (await (await cache.match(req))?.text()) ?? "",
        });
    }
    return out;
  });

test("offline, Home → Accounts → Goals → Home stays in the page: no unlock, no wait", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const run = profiles(browser);
  const email = newEmail("offline-moves");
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

    // Router data for every screen, kept at install, and none of it this household's.
    await expect
      .poll(async () => (await routerCopies(p)).map((c) => c.path), {
        timeout: 30_000,
      })
      .toEqual(expect.arrayContaining(["/", "/accounts", "/goals"]));
    for (const copy of await routerCopies(p))
      expect(copy.body, copy.path).not.toContain(email);

    // Lives only as long as this page: a full load would drop it, and the household key with it.
    await p.evaluate(() => {
      (window as unknown as { kept: number }).kept = 368;
    });
    const stillHere = () =>
      p.evaluate(() => (window as unknown as { kept?: number }).kept);

    // Every request held, as with Tailscale connected in airplane mode.
    await p.context().route("**/*", () => {});

    // The first change learns the network is down: the bar shows while it waits.
    await p.getByRole("link", { name: "Accounts", exact: true }).click();
    await expect(p.getByText("Loading…")).toBeVisible();
    await expect(p.getByRole("heading", { name: "Accounts" })).toBeVisible({
      timeout: 10_000,
    });
    expect(new URL(p.url()).pathname).toBe("/accounts");
    expect(await stillHere()).toBe(368);

    // From then on, at once.
    await p.getByRole("link", { name: "← Home" }).click();
    await expect(appHeading(p)).toBeVisible({ timeout: 10_000 });
    let started = Date.now();
    await p.getByRole("link", { name: "Goals", exact: true }).click();
    await expect(
      p.getByRole("heading", { name: "Goals", exact: true }),
    ).toBeVisible({ timeout: 10_000 });
    expect(Date.now() - started).toBeLessThan(1_500);

    started = Date.now();
    await p.getByRole("link", { name: "← Home" }).click();
    await expect(appHeading(p)).toBeVisible({ timeout: 10_000 });
    expect(Date.now() - started).toBeLessThan(1_500);

    expect(await stillHere()).toBe(368);
    await expect(p.getByLabel("Email")).toHaveCount(0);
    await expect(p.getByLabel("Passphrase")).toHaveCount(0);
    await expect(p.getByText("Loading…")).toHaveCount(0);
    await p.context().unrouteAll({ behavior: "ignoreErrors" });
  } finally {
    await run.close();
  }
});
