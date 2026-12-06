// Shared steps for the user-guide screenshots (#230, #231, ADR-0087). Every page they touch is
// on the throwaway E2E stack; `assertSynthetic` refuses anything else before a shot is taken.
import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { E2E_ENV, E2E_ORIGIN } from "../e2e/env";

const OUT = "docs/guide/img";
export const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const LOOPBACK = new Set(["localhost", "127.0.0.1"]);

/** The only stack these scripts may photograph: the local, throwaway E2E one. */
export function assertSynthetic(baseURL: string | undefined) {
  const db = new URL(E2E_ENV.DATABASE_URL.replace(/^postgres:/, "http:"));
  if (baseURL !== E2E_ORIGIN || !LOOPBACK.has(new URL(baseURL).hostname))
    throw new Error(`guide:shots runs only against ${E2E_ORIGIN}`);
  if (!LOOPBACK.has(db.hostname))
    throw new Error("guide:shots runs only against the local E2E database");
  mkdirSync(OUT, { recursive: true });
}

/**
 * Saves `name`-phone.png, and `name`-desktop.png when the layout differs on desktop. For a
 * sheet (fixed, scrolling inside itself) `focus` names the part the picture is about, and the
 * shot is the phone screen rather than the full page.
 */
export async function shot(
  page: Page,
  name: string,
  desktop = true,
  focus?: Locator,
) {
  // The E2E build carries a test-only record probe (ADR-0036); no real build has it.
  await page.addStyleTag({
    content: '[aria-label="E2E record probe"] { display: none !important; }',
  });
  await page.setViewportSize(PHONE);
  // No hover tooltips (the timeline draws one under the last click).
  await page.mouse.move(0, 0);
  if (focus) await focus.scrollIntoViewIfNeeded();
  // A sheet is fixed to the viewport, so a full-page shot would show the page under it.
  await page.screenshot({
    path: `${OUT}/${name}-phone.png`,
    fullPage: !focus,
  });
  if (desktop) {
    await page.setViewportSize(DESKTOP);
    await page.screenshot({ path: `${OUT}/${name}-desktop.png` });
    await page.setViewportSize(PHONE);
  }
}

/** Dismisses the first-week banners so the screen itself is what shows. */
export async function quietBanners(page: Page) {
  for (const name of ["Not now", "Got it"]) {
    const button = page.getByRole("button", { name, exact: true });
    if (await button.isVisible()) await button.click();
  }
}

/** Settled: "Syncing…" gone ("Synced" itself is hidden at phone width, UX §2.3). */
export const settled = (page: Page) =>
  expect(page.getByText("Syncing…")).toBeHidden({ timeout: 30_000 });

export async function setName(page: Page, name: string) {
  await page.getByLabel("What should your household call you?").fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("You appear as")).toBeVisible();
}

/** Opens Add anything at a kind's form. */
export async function openForm(page: Page, bucket: string, kind: string) {
  await page
    .getByRole("button", { name: /^(Add|Add your first account)$/ })
    .click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: bucket }).click();
  await form.getByRole("button", { name: kind, exact: true }).click();
  return form;
}

export async function addAccount(
  page: Page,
  bucket: string,
  kind: string,
  name: string,
  value: string,
) {
  const form = await openForm(page, bucket, kind);
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Current value ₹").fill(value);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();
}

/** A short, fresh address, so the invite screens stay readable. */
export const guideEmail = (who: string) =>
  `${who}.${Date.now().toString(36).slice(-5)}@e2e.test`;
