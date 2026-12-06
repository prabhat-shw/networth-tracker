// Generates the user guide's screenshots (#230, #231, ADR-0087), part 1: signing in, the
// recovery kit, inviting a member, sync states, lock, unlock and recovery. Drives the real UI on
// the throwaway E2E stack with a household invented for the run: fresh invite-only accounts,
// made-up names and amounts. `assertSynthetic` refuses any other origin or database, so a real
// household can never be photographed. Run with `pnpm guide:shots`; PNGs land in docs/guide/img/.
import { expect, type Page, test } from "@playwright/test";
import {
  appHeading,
  codeUnder,
  firstRun,
  invite,
  profiles,
  signIn,
} from "../e2e/support";
import {
  addAccount,
  assertSynthetic,
  guideEmail,
  PHONE,
  quietBanners,
  setName,
  settled,
  shot,
} from "./shoot";

const PASS = "guide only: tamarind kite harbour";

/** The kit chooser → the 24 words (photographed) → the two words typed back. */
async function kitWithShot(page: Page, heading: string) {
  await expect(page.getByRole("heading", { name: heading })).toBeVisible({
    timeout: 30_000,
  });
  await shot(page, "protect-first", false);
  await page.getByRole("button", { name: "Save a recovery kit" }).click();
  const list = page.getByRole("list", { name: "Recovery words" });
  await expect(list).toBeVisible({ timeout: 30_000 });
  await shot(page, "recovery-kit", false);
  const words = await list
    .getByRole("listitem")
    .evaluateAll((items) =>
      items.map((li) => li.lastElementChild?.textContent ?? ""),
    );
  for (const field of await page.getByLabel(/^Word \d+$/).all()) {
    const label = await field.evaluate(
      (el) => el.closest("label")?.textContent ?? "",
    );
    await field.fill(words[Number(/Word (\d+)/.exec(label)?.[1]) - 1]);
  }
  await page.getByRole("button", { name: "Done" }).click();
}

test("guide: sign-in, recovery kit, invite, sync states, lock and recovery", async ({
  browser,
}, info) => {
  assertSynthetic(info.project.use.baseURL);
  test.setTimeout(420_000);
  const run = profiles(browser);
  const email = { a: guideEmail("asha"), b: guideEmail("ravi") };

  try {
    // Signing in: the first thing anyone sees.
    invite(email.a);
    const a = await run.open();
    await a.setViewportSize(PHONE);
    await a.goto("/");
    await expect(a.getByLabel("Email")).toBeVisible();
    await shot(a, "sign-in", false);
    await signIn(a, email.a);
    await firstRun(a);
    await expect(appHeading(a)).toBeVisible();
    await setName(a, "Asha");
    await shot(a, "first-run", false);
    await quietBanners(a);

    // Inviting a member: the first invite asks for a way back in first (ADR-0040).
    await a.getByRole("button", { name: "Invite a member" }).click();
    await a.getByLabel("Invite member").fill(email.b);
    await a.getByRole("button", { name: "Invite", exact: true }).click();
    await kitWithShot(a, "Protect your account first");
    await expect(a.getByText("⏳ Invite pending")).toBeVisible({
      timeout: 30_000,
    });
    await shot(a, "invite-pending", false);

    invite(email.b);
    const b = await run.open();
    await b.setViewportSize(PHONE);
    await signIn(b, email.b);
    await firstRun(b);
    const bCode = await codeUnder(b, "Your code");
    await shot(b, "waiting-to-join", false);

    await a.reload();
    await expect(appHeading(a)).toBeVisible({ timeout: 30_000 });
    await quietBanners(a);
    await a.getByRole("button", { name: "Invite a member" }).click();
    await a.getByRole("button", { name: new RegExp(email.b) }).click();
    const check = a.getByRole("dialog", { name: "Check their code" });
    expect(await codeUnder(a, `${email.b}'s code`)).toBe(bCode);
    await shot(a, "check-code", false);
    await check.getByRole("button", { name: /It matches/ }).click();
    await expect(a.getByText("🔑 Has access")).toHaveCount(2);

    await expect(
      b.getByRole("heading", { name: "Check who added you" }),
    ).toBeVisible({ timeout: 20_000 });
    await shot(b, "check-who-added-you", false);
    await b.getByRole("button", { name: "Yes — open household" }).click();
    await expect(appHeading(b)).toBeVisible();
    await setName(b, "Ravi");

    // Sync states. Ravi has no way back in yet, so his edit waits on his device (ADR-0040).
    await quietBanners(b);
    await addAccount(
      b,
      "Cash & Bank",
      "Bank account",
      "Ravi's savings",
      "60,000",
    );
    await expect(b.getByText("Changes are waiting")).toBeVisible({
      timeout: 30_000,
    });
    await shot(b, "sync-waiting", false);

    // Offline is information, not an alarm.
    await a.goto("/");
    await expect(appHeading(a)).toBeVisible({ timeout: 30_000 });
    await quietBanners(a);
    await a.context().setOffline(true);
    // The indicator reports a failed run, so make an edit for it to try.
    await addAccount(a, "Cash & Bank", "Cash in hand", "Cash at home", "8,000");
    await expect(a.getByText("You're offline")).toBeVisible({
      timeout: 30_000,
    });
    await shot(a, "offline", false);
    await a.context().setOffline(false);
    await settled(a);

    // Settings → Security: a passphrase as a second way back in, then app lock on.
    await a.goto("/settings");
    await expect(a.getByRole("heading", { name: "Settings" })).toBeVisible({
      timeout: 30_000,
    });
    await a.getByRole("button", { name: "Add a way back in" }).click();
    await a.getByRole("button", { name: "Choose a passphrase" }).click();
    await a.getByLabel("Passphrase").fill(PASS);
    await a.getByRole("button", { name: "Save passphrase" }).click();
    await expect(
      a.getByRole("listitem").filter({ hasText: "Passphrase" }),
    ).toBeVisible();
    const appLock = a.getByRole("switch");
    await appLock.click();
    await expect(appLock).toBeChecked();
    await shot(a, "security", false);

    // Lock now → the unlock screen; the passphrase opens it again.
    await a.getByRole("button", { name: "Lock now" }).click();
    await expect(a.getByLabel("Passphrase")).toBeVisible({ timeout: 30_000 });
    await shot(a, "unlock", false);
    await a.getByLabel("Passphrase").fill(PASS);
    await a.getByRole("button", { name: "Unlock", exact: true }).click();
    const notNow = a.getByRole("button", { name: "Not now" });
    const settings = a.getByRole("heading", { name: "Settings" });
    await expect(settings.or(notNow)).toBeVisible({ timeout: 30_000 });
    if (await notNow.isVisible()) await notNow.click();

    // A new phone: sign in, then the recovery kit instead of the passphrase.
    const a2 = await run.open();
    await a2.setViewportSize(PHONE);
    await signIn(a2, email.a);
    await a2.getByRole("button", { name: "Use recovery kit instead" }).click();
    await expect(a2.getByLabel("Recovery kit words")).toBeVisible();
    await shot(a2, "recover-with-kit", false);
  } finally {
    await run.close();
  }
});
