// Signing devices out (#339, ADR-0128): the first device ends the second one's session, whose
// next request gets a 401; signing out here leaves no device key and no household records.
import { expect, type Page, test } from "@playwright/test";
import {
  appHeading,
  database,
  deviceSlots,
  expectNoLeaks,
  firstRun,
  invite,
  newEmail,
  profiles,
  protectWithKit,
  signIn,
} from "./support";

/** Rows in each table of the app's record store. */
const storedRows = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("nwt-records");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const out: Record<string, number> = {};
      for (const name of db.objectStoreNames)
        out[name] = await new Promise<number>((resolve, reject) => {
          const req = db.transaction(name).objectStore(name).count();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      return out;
    } finally {
      db.close();
    }
  });

/** The paths the service worker kept (ADR-0131). */
const keptPaths = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    for (const key of await caches.keys())
      for (const req of await (await caches.open(key)).keys())
        out.push(new URL(req.url).pathname);
    return out;
  });

/** The page's own fetch, so it carries this device's session and nothing else. */
const householdsStatus = (page: Page) =>
  page.evaluate(async () => (await fetch("/api/households")).status);

test("signing out another device cuts it off; signing out here leaves nothing behind", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const run = profiles(browser);
  const sql = database();
  const email = newEmail("out");
  const name = `Asha ${Date.now()}`;
  try {
    invite(email);
    const p = await run.open();
    await signIn(p, email);
    await firstRun(p);

    // Without a way back in, this device can't be signed out.
    await p.goto("/settings");
    await expect(p.getByText("Add a way back in first")).toBeVisible({
      timeout: 30_000,
    });
    await p.getByRole("button", { name: "Add a way back in" }).click();
    const words = await protectWithKit(p, "Add a way back in");
    await p.goto("/");
    await p.getByLabel("What should your household call you?").fill(name);
    await p.getByRole("button", { name: "Save", exact: true }).click();
    await expect(p.getByText("You appear as")).toBeVisible();

    const q = await run.open();
    await signIn(q, email);
    await expect(q.getByText(email)).toBeVisible({ timeout: 30_000 });
    expect(await householdsStatus(q)).toBe(200);

    await p.goto("/settings");
    const list = p.getByRole("region", { name: "Signed-in devices" });
    await expect(list.getByRole("listitem")).toHaveCount(2, {
      timeout: 30_000,
    });
    await list
      .getByRole("listitem")
      .filter({ hasNotText: "This device" })
      .getByRole("button")
      .click();
    await p.getByRole("button", { name: "Yes, sign out" }).click();
    await expect(list.getByRole("listitem")).toHaveCount(1);
    expect(await householdsStatus(q)).toBe(401);
    expect(await householdsStatus(p)).toBe(200);

    expect(await deviceSlots(p)).toHaveLength(1);
    expect((await storedRows(p)).envelopes).toBeGreaterThan(0);
    expect(await keptPaths(p)).toContain("/settings");
    await p.getByRole("button", { name: "Sign out this device" }).click();
    await p.getByRole("button", { name: "Yes, sign out" }).click();
    await expect(p.getByLabel("Email")).toBeVisible({ timeout: 30_000 });
    expect(await householdsStatus(p)).toBe(401);
    expect(await deviceSlots(p)).toEqual([]);
    expect(Object.values(await storedRows(p))).toEqual([0, 0, 0]);
    // The worker's copies went too (ADR-0131): Settings was kept, and isn't any more.
    expect(await keptPaths(p)).not.toContain("/settings");
    await p.reload();
    await expect(p.getByLabel("Email")).toBeVisible({ timeout: 30_000 });
    await expect(appHeading(p)).toHaveCount(0);

    await expectNoLeaks(run, sql, [name, words.slice(0, 4).join(" ")]);
  } finally {
    await run.close();
    await sql.end();
  }
});
