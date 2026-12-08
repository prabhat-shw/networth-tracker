// Keyboard audit (#233, ADR-0091; UX.md §9): a dialog opened from the keyboard keeps Tab inside
// it, Escape closes it, and focus is back on the button that opened it. A dialog opened by a
// deep link (`/accounts#edit=<id>`, ADR-0089) closes to that record's name in the list, and
// when the opener itself goes away (the first-account button becomes "Add"), focus lands on
// the page heading rather than the document body.
import { expect, type Page, test } from "@playwright/test";
import {
  appHeading,
  database,
  firstRun,
  invite,
  newEmail,
  profiles,
  protectWithKit,
  signIn,
} from "./support";

/**
 * Tabs `n` times: focus never lands on the page behind the open modal dialog. Past the last
 * control Chrome hands focus to its own UI (the body, from the page's view) and the next Tab
 * wraps back into the dialog; that is the native trap (ADR-0091).
 */
async function expectTrapped(page: Page, n = 30) {
  const where: string[] = [];
  for (let i = 0; i < n; i++) {
    await page.keyboard.press("Tab");
    where.push(
      await page.evaluate(() => {
        const a = document.activeElement;
        if (!a || a === document.body) return "browser";
        return a.closest("dialog[open]") ? "dialog" : "page";
      }),
    );
  }
  expect(where, "Tab reached the page behind the dialog").not.toContain("page");
  // It wrapped: back inside the dialog after passing through the browser's UI.
  const out = where.indexOf("browser");
  if (out >= 0) expect(where.slice(out)).toContain("dialog");
  else expect(where).toContain("dialog");
}

test("dialogs trap focus and return it to their opener", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const run = profiles(browser);
  const email = newEmail("focus");
  invite(email);
  const page = await run.open();
  await signIn(page, email);
  await firstRun(page);
  await expect(appHeading(page)).toBeVisible();
  // Push needs a recovery method (ADR-0040): the deep link below needs the record's id.
  await page.goto("/settings");
  await page.getByRole("button", { name: "Add a way back in" }).click();
  await protectWithKit(page, "Add a way back in");
  await page.goto("/");
  await expect(appHeading(page)).toBeVisible({ timeout: 30_000 });

  const sql = database();
  try {
    // Add anything, opened with the keyboard from Home's first-account button.
    const opener = page.getByRole("button", { name: "Add your first account" });
    await opener.focus();
    await page.keyboard.press("Enter");
    const picker = page.getByRole("dialog", { name: "What is it?" });
    await expect(picker).toBeVisible();
    await expectTrapped(page);
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await expect(opener).toBeFocused();

    // Save the first account: its button is replaced by "Add", so focus goes to the heading.
    const [{ householdId }] = await sql<{ householdId: string }[]>`
      select m.household_id as "householdId" from household_members m
      join "user" u on u.id = m.member_id where u.email = ${email}`;
    const ids = async () =>
      (
        await sql<{ id: string }[]>`select id from records
          where household_id = ${householdId} and not deleted`
      ).map((r) => r.id);
    const before = new Set(await ids());
    await opener.focus();
    await page.keyboard.press("Enter");
    await picker.getByRole("button", { name: "Deposits" }).click();
    const form = page.getByRole("dialog");
    await form
      .getByRole("button", { name: "Fixed deposit", exact: true })
      .click();
    await form.getByLabel("Name").fill("Focus FD");
    await form.getByLabel("Current value ₹").fill("100000");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form).toBeHidden();
    await expect(appHeading(page)).toBeFocused();

    // The record's id, for the deep link: the one live record that wasn't there before.
    let fd = "";
    await expect
      .poll(
        async () => {
          const added = (await ids()).filter((id) => !before.has(id));
          // Records are pushed on a sync trigger: a reload is one (see settle() in M5).
          if (added.length === 0) {
            await page.reload();
            await expect(appHeading(page)).toBeVisible({ timeout: 30_000 });
          }
          // The first save may also write today's snapshot: the asset opens the edit form.
          for (const id of added) {
            // A fresh load each time: a hash-only change on /accounts would not reload.
            await page.goto("about:blank");
            await page.goto(`/accounts#edit=${id}`);
            const edit = page.getByRole("dialog", {
              name: "Edit Fixed deposit",
            });
            // `isVisible` checks once; wait for the app to unlock and list the records.
            const opened = await edit
              .waitFor({ state: "visible", timeout: 20_000 })
              .then(
                () => true,
                () => false,
              );
            if (opened) {
              fd = id;
              return id;
            }
          }
          return "";
        },
        // Slow enough to stay under the auth rate limit (30 calls a minute) on reloads.
        { timeout: 90_000, intervals: [3_000] },
      )
      .not.toBe("");

    // Deep link: the form opened on load; Escape closes it to the record's name.
    const edit = page.getByRole("dialog", { name: "Edit Fixed deposit" });
    await expect(edit).toBeVisible();
    expect(page.url()).toContain(`#edit=${fd}`);
    await expectTrapped(page);
    await page.keyboard.press("Escape");
    await expect(edit).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Focus FD", exact: true }),
    ).toBeFocused();

    // The transactions sheet: same trap, ✕ returns to its row button.
    const sheetOpener = page.getByRole("button", {
      name: "Transactions for Focus FD",
    });
    await sheetOpener.focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: "Focus FD: transactions" });
    await expect(sheet).toBeVisible();
    await expectTrapped(page);
    await sheet.getByRole("button", { name: "Close" }).press("Enter");
    await expect(sheet).toBeHidden();
    await expect(sheetOpener).toBeFocused();
  } finally {
    await sql.end();
    await run.close();
  }
});
