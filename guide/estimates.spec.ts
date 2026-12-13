// User-guide screenshots, part 4 (#328, ADR-0087): estimated values (M7). A made-up member on
// the throwaway E2E stack adds holdings whose values were typed months ago: a PPF, an RSU grant,
// a chit that has since taken its prize, a car on the default curve, and a flat last valued
// over a year ago. Dates count back from the real day, so the estimates are always "today's".
// Prices are the E2E fixtures (a synthetic US ticker), never a real feed.
import { expect, type Page, test } from "@playwright/test";
import { fixture, HELD, ingestFixtures, istDaysAgo } from "../e2e/prices";
import {
  appHeading,
  database,
  firstRun,
  invite,
  profiles,
  protectWithKit,
  signIn,
} from "../e2e/support";
import {
  assertSynthetic,
  guideEmail,
  openForm,
  PHONE,
  quietBanners,
  setName,
  settled,
  shot,
} from "./shoot";

/** Fills the shared fields of an open form, with the value's date `asOf`. */
async function common(
  form: ReturnType<Page["getByRole"]>,
  name: string,
  value: string,
  asOf: string,
) {
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Current value ₹").fill(value);
  await form.getByLabel("As of", { exact: true }).fill(asOf);
}

async function save(form: ReturnType<Page["getByRole"]>) {
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();
}

test("guide: estimated values and the yearly revalue nudge", async ({
  browser,
}, info) => {
  assertSynthetic(info.project.use.baseURL);
  test.setTimeout(300_000);
  const run = profiles(browser);
  const sql = database();
  const email = guideEmail("asha");

  try {
    // Today's US prices and USD, for the RSU grant.
    await sql`delete from price_universes`;
    const today = istDaysAgo(0);
    await ingestFixtures([fixture("us", today), fixture("fx", today)]);

    invite(email);
    const a = await run.open();
    await a.setViewportSize(PHONE);
    await a.goto("/");
    await signIn(a, email);
    await firstRun(a);
    await expect(appHeading(a)).toBeVisible();
    // A recovery method first, so her changes sync and no "Changes are waiting" banner shows.
    await a.goto("/settings");
    await a.getByRole("button", { name: "Add a way back in" }).click();
    await protectWithKit(a, "Add a way back in");
    await a.goto("/");
    await expect(appHeading(a)).toBeVisible({ timeout: 30_000 });
    await setName(a, "Asha");
    await quietBanners(a);

    // A PPF passbook figure from 400 days ago: interest since then is estimated.
    let form = await openForm(a, "Retirement & Small Savings", "PPF");
    await common(form, "PPF", "4,50,000", istDaysAgo(400));
    await save(form);

    // An RSU grant: 400 units over four years, quarterly, a one-year cliff, ~19 months in.
    form = await openForm(a, "Investments", "RSU / ESPP");
    await common(form, "Employer RSUs", "1", today);
    await form.getByLabel("Vested units", { exact: true }).fill("150");
    await form.getByLabel("Ticker", { exact: true }).fill(HELD.us.code);
    await form.getByLabel("Vesting start").fill(istDaysAgo(580));
    await form.getByLabel("Vesting schedule").selectOption("quarterly");
    await form.getByLabel("Unvested units (not in net worth)").fill("250");
    await form.getByLabel("Total units granted").fill("400");
    await form.getByLabel("Vests over (months)").fill("48");
    await form.getByLabel("Cliff (months)").fill("12");
    await save(form);

    // A chit typed 100 days ago with 6 of 20 months paid; the prize came in month 8.
    form = await openForm(a, "Lending & Loans", "Chit fund");
    await common(form, "Office chit", "30,000", istDaysAgo(100));
    await form.getByLabel("Monthly instalment ₹").fill("5,000");
    await form.getByLabel("Months paid").fill("6");
    await form.getByLabel("Total months").fill("20");
    await form.getByLabel("Prize taken in month").fill("8");
    await form.getByLabel("Prize amount ₹").fill("90,000");
    await save(form);

    // A car on the curve the form fills in (15% declining balance).
    form = await openForm(a, "Property & Valuables", "Vehicle");
    await common(form, "Car", "8,00,000", istDaysAgo(500));
    await save(form);

    // A flat nothing can estimate, last valued over a year ago.
    form = await openForm(a, "Property & Valuables", "Real estate");
    await common(form, "Flat", "85,00,000", istDaysAgo(400));
    await save(form);
    await settled(a);

    // Home: the revalue nudge.
    await a.reload();
    await expect(appHeading(a)).toBeVisible({ timeout: 30_000 });
    // Nothing is earmarked yet, so that nudge comes first and this one folds under "1 more".
    await a.getByRole("button", { name: "1 more" }).click();
    const update = a.getByRole("link", { name: "Update it" });
    await expect(update).toBeVisible({ timeout: 30_000 });
    await shot(a, "revalue-nudge", false, update);

    // Accounts: every estimated row with its caption, the RSU's unvested units, the won chit.
    await a.goto("/accounts");
    await expect(a.getByText(/unvested · not counted/)).toBeVisible({
      timeout: 30_000,
    });
    await expect(a.getByText(/of instalments left/)).toBeVisible();
    await shot(a, "estimated-accounts");

    // "Record N vested": a vest date becomes a tax lot.
    await a.getByRole("button", { name: /^Record [\d.]+ vested$/ }).click();
    const sheet = a.getByRole("dialog");
    await expect(sheet.getByLabel(/^Cost per unit on /).first()).toBeVisible();
    await shot(a, "rsu-record-vested", false, sheet);
  } finally {
    await run.close();
    await sql.end();
  }
});
