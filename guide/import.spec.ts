// User-guide screenshots, part 3 (#270, ADR-0087): importing statements. A made-up member on the
// throwaway E2E stack imports a password-protected CAS built for the run, then a bank CSV onto
// her bank account. Every statement here is synthetic (ADR-0098 §11): invented investor, PAN,
// folios, ISINs and narrations, drawn by the test PDF builder, never a real statement.
import { expect, test } from "@playwright/test";
import { buildPdf } from "@/parsers/pdf/pdf-fixture";
import { appHeading, firstRun, invite, profiles, signIn } from "../e2e/support";
import { bankCsv, CAS, CAS_PASSWORD } from "./import-fixtures";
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

test("guide: importing a CAS and a bank statement", async ({
  browser,
}, info) => {
  assertSynthetic(info.project.use.baseURL);
  test.setTimeout(300_000);
  const run = profiles(browser);
  const email = guideEmail("asha");

  try {
    invite(email);
    const a = await run.open();
    await a.setViewportSize(PHONE);
    await a.goto("/");
    await signIn(a, email);
    await firstRun(a);
    await expect(appHeading(a)).toBeVisible();
    await setName(a, "Asha");
    await quietBanners(a);
    await addAccount(
      a,
      "Cash & Bank",
      "Bank account",
      "Salary account",
      "1,40,000",
    );
    await settled(a);

    // The import screen, reached from Accounts.
    await a.goto("/accounts");
    await a.getByRole("link", { name: "Import a spreadsheet" }).click();
    const file = a.getByLabel("Choose a file");
    await expect(file).toBeVisible({ timeout: 30_000 });
    await shot(a, "import-pick", false);

    // A protected CAS asks for its password, on this device.
    await file.setInputFiles({
      name: "cas-sample.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await buildPdf([CAS], { password: CAS_PASSWORD })),
    });
    const password = a.getByLabel("PDF password");
    await expect(password).toBeFocused({ timeout: 30_000 });
    await shot(a, "import-password", false);
    await password.fill(CAS_PASSWORD);
    await a.getByRole("button", { name: "Open", exact: true }).click();

    // The review: the investor's name to confirm, one row per folio.
    const owner = a.getByLabel(/^Who is .ASHA GUIDEPERSON.\?$/);
    await expect(owner).toBeVisible({ timeout: 30_000 });
    await expect(a.getByText(/Guide Flexi Cap Fund/).first()).toBeVisible();
    await shot(a, "import-review");
    await owner.selectOption({ label: "Asha" });
    await a.getByRole("button", { name: /^Import \d+ rows?$/ }).click();
    await expect(a.getByText(/^Imported: /)).toBeVisible({ timeout: 30_000 });
    await shot(a, "import-done", false);

    // A bank CSV: its columns are recognised, its date format is asked once.
    await a.goto("/import");
    await a.getByLabel("Choose a file").setInputFiles({
      name: "bank-sample.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(bankCsv()),
    });
    const format = a.getByLabel("Date format");
    await expect(format).toBeVisible({ timeout: 30_000 });
    await format.selectOption("DD/MM/YYYY");
    await shot(a, "import-mapping", false);
    await a.getByRole("button", { name: "Use these columns" }).click();

    // The bank step: legs onto the one bank account, and its new balance.
    await expect(
      a.getByRole("heading", { name: "Add a bank statement" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(a.getByText(/^Balance becomes /)).toBeVisible();
    await shot(a, "import-bank", false);
    await a.getByRole("button", { name: /^Add \d+ transactions?$/ }).click();
    await expect(a.getByText(/^Imported: /)).toBeVisible({ timeout: 30_000 });
  } finally {
    await run.close();
  }
});
