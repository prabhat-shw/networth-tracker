// Succession packet (#248, ADR-0097). A writes a note and prints it; B reads it after sync,
// read-only. The print view is checked under print media. Neither the note's text, its
// contacts nor the word "succession" reaches the server, an API request or browser storage
// (page and script URLs name the route, which says only that the screen was opened).
import { expect, type Page, test } from "@playwright/test";
import { pairHousehold } from "./household";
import { database, expectNoLeaks, newEmail, profiles } from "./support";

declare global {
  interface Window {
    __printed?: {
      title: string;
      text: string;
      shown: boolean;
      screenHidden: boolean;
    };
  }
}

/** Replaces `window.print` with a probe that records the page as it would print. */
const probePrint = (page: Page) =>
  page.evaluate(() => {
    window.print = () => {
      const view = document.querySelector<HTMLElement>(
        '[data-testid="succession-print"]',
      );
      const main = document.querySelector("main");
      window.__printed = {
        title: document.title,
        text: view?.innerText ?? "",
        shown: !!view && getComputedStyle(view).display !== "none",
        screenHidden: !!main && getComputedStyle(main).display === "none",
      };
    };
  });

test("succession: A writes and prints, B reads it read-only, nothing leaks", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const run = profiles(browser);
  const sql = database();
  const tag = Date.now();
  const text = {
    where: `Will in the steel almirah ${tag}`,
    what: `Call the lawyer before the bank ${tag}`,
    contact: `Ravi Iyer ${tag}`,
    phone: `+91 98${String(tag).slice(-8)}`,
  };
  try {
    const { a, b, words } = await pairHousehold(
      run,
      newEmail("suca"),
      newEmail("sucb"),
    );

    await a.goto("/settings");
    await a
      .getByRole("link", { name: /If something happens to me/ })
      .first()
      .click();
    await a.getByLabel("Where things are").fill(text.where);
    await a.getByLabel("What to do").fill(text.what);
    await a.getByRole("button", { name: "Add a contact" }).click();
    await a.getByLabel("Name").fill(text.contact);
    await a.getByLabel("Phone").fill(text.phone);
    await a.getByRole("button", { name: "Save" }).click();
    await expect(a.getByText(/^Saved\./)).toBeVisible();

    await probePrint(a);
    await a.getByRole("button", { name: "Print", exact: true }).click();
    await expect(a.getByText(/A printed copy isn't encrypted/)).toBeVisible();
    await a.emulateMedia({ media: "print" });
    // Under print media the screen is display:none, out of the accessibility tree: find the
    // button with `includeHidden` and dispatch the click rather than aim it.
    await a
      .getByRole("button", { name: "Print now", includeHidden: true })
      .dispatchEvent("click");
    await expect
      .poll(() => a.evaluate(() => window.__printed), { timeout: 10_000 })
      .toBeTruthy();
    const printed = await a.evaluate(() => window.__printed);
    expect(printed?.title).toBe("Household note");
    expect(printed?.shown).toBe(true);
    expect(printed?.screenHidden).toBe(true);
    for (const s of [text.where, text.what, text.contact, text.phone])
      expect(printed?.text).toContain(s);
    expect(printed?.text).toContain(
      "Not encrypted. Replaces any earlier print.",
    );
    expect(printed?.text).not.toMatch(/₹/);
    await a.emulateMedia({ media: "screen" });

    await b.goto("/settings/succession");
    const note = b.locator("summary", { hasText: /'s note$/ });
    await expect(note).toBeVisible({ timeout: 60_000 });
    await expect(b.getByText(text.where)).toBeHidden();
    await note.click();
    await expect(b.getByText(text.where)).toBeVisible();
    await expect(b.getByText(text.contact)).toBeVisible();
    // B's own form stays B's: A's text is shown, never editable.
    await expect(b.getByLabel("Where things are")).toHaveValue("");

    await expectNoLeaks(run, sql, [...Object.values(text), words.join(" ")]);
    const api = run.requests.filter((r) =>
      new URL(r.split("\n")[0].split(" ")[1]).pathname.startsWith("/api/"),
    );
    await expectNoLeaks({ ...run, requests: api }, sql, ["succession"]);
  } finally {
    await run.close();
    await sql.end();
  }
});
