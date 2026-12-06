// Generates the user guide's screenshots (#230, ADR-0087). Drives the real UI on the throwaway
// E2E stack with a household invented for the run: fresh invite-only accounts, made-up names
// and amounts. It refuses any other origin or database, so a real household can never be
// photographed. Run with `pnpm guide:shots`; PNGs land in docs/guide/img/.
import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { E2E_ENV, E2E_ORIGIN } from "../e2e/env";
import {
  appHeading,
  firstRun,
  invite,
  newEmail,
  protectWithKit,
  signIn,
} from "../e2e/support";

const OUT = "docs/guide/img";
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const LOOPBACK = new Set(["localhost", "127.0.0.1"]);

/** The only stack this script may photograph: the local, throwaway E2E one. */
function assertSynthetic(baseURL: string | undefined) {
  const db = new URL(E2E_ENV.DATABASE_URL.replace(/^postgres:/, "http:"));
  if (baseURL !== E2E_ORIGIN || !LOOPBACK.has(new URL(baseURL).hostname))
    throw new Error(`guide:shots runs only against ${E2E_ORIGIN}`);
  if (!LOOPBACK.has(db.hostname))
    throw new Error("guide:shots runs only against the local E2E database");
}

/** Saves `name`-phone.png, and `name`-desktop.png when the layout differs on desktop. */
async function shot(page: Page, name: string, desktop = true) {
  // The E2E build carries a test-only record probe (ADR-0036); no real build has it.
  await page.addStyleTag({
    content: '[aria-label="E2E record probe"] { display: none !important; }',
  });
  await page.setViewportSize(PHONE);
  await page.screenshot({ path: `${OUT}/${name}-phone.png`, fullPage: true });
  if (desktop) {
    await page.setViewportSize(DESKTOP);
    await page.screenshot({ path: `${OUT}/${name}-desktop.png` });
    await page.setViewportSize(PHONE);
  }
}

/** Dismisses the first-week banners so the screen itself is what shows. */
async function quietBanners(page: Page) {
  for (const name of ["Not now", "Got it"]) {
    const button = page.getByRole("button", { name, exact: true });
    if (await button.isVisible()) await button.click();
  }
}

async function addAccount(
  page: Page,
  bucket: string,
  kind: string,
  name: string,
  value: string,
) {
  await page
    .getByRole("button", { name: /^(Add|Add your first account)$/ })
    .click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: bucket }).click();
  await form.getByRole("button", { name: kind, exact: true }).click();
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Current value ₹").fill(value);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();
}

test("guide screenshots from a synthetic household", async ({ page }, info) => {
  assertSynthetic(info.project.use.baseURL);
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize(PHONE);

  // Sign-in: the first thing anyone sees.
  const email = newEmail("guide");
  invite(email);
  await page.goto("/");
  await expect(page.getByLabel("Email")).toBeVisible();
  await shot(page, "sign-in", false);

  // Home with a small, made-up household.
  await signIn(page, email);
  await firstRun(page);
  await expect(appHeading(page)).toBeVisible();
  // A named member with a recovery kit: the state the guide tells people to reach.
  await page.getByLabel("What should your household call you?").fill("Asha");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("You appear as")).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Add a way back in" }).click();
  await protectWithKit(page, "Add a way back in");
  await page.goto("/");
  await expect(appHeading(page)).toBeVisible({ timeout: 30_000 });
  await quietBanners(page);
  await addAccount(
    page,
    "Cash & Bank",
    "Bank account",
    "Salary account",
    "1,85,000",
  );
  await addAccount(page, "Deposits", "Fixed deposit", "Bank FD", "3,00,000");
  await expect(
    page
      .getByRole("region", { name: "Net worth" })
      .getByText("₹4,85,000", { exact: true }),
  ).toBeVisible();
  await quietBanners(page);
  // Settled: "Syncing…" gone ("Synced" itself is hidden at phone width, UX §2.3).
  await expect(page.getByText("Syncing…")).toBeHidden({ timeout: 30_000 });
  await shot(page, "home");
});
