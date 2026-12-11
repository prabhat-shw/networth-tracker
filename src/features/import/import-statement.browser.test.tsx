// Import screen, PDF and CSV (#262, ADR-0107): a protected CAS asks for its password, a wrong
// one is asked again in place, an unknown PDF and a bank CSV (until #265) is refused
// (unknown CSV headers: `import-mapping.browser.test.tsx`).
// Synthetic only: every name, folio, PAN and ISIN below is invented (ADR-0098 §11).
import { describe, expect, it } from "vitest";
import { fakeSync, mount } from "@/features/add/test-sync";
import { ISIN_A, universes } from "@/parsers/cas/cas-fixture";
import { buildPdf, type FixtureText } from "@/parsers/pdf/pdf-fixture";
import { ImportPage } from "./import-page";

/** `|` splits a line into cells; lines run down the page from the top. */
function page(...rows: string[]): FixtureText[] {
  return rows.flatMap((row, i) =>
    row.split("|").map((text, k) => ({
      x: 40 + k * 90,
      y: 760 - i * 14,
      text: text.trim(),
    })),
  );
}

const CAMS = page(
  "Consolidated Account Statement",
  "01-Jan-2025 To 30-Nov-2026",
  "Email Id: test.person@example.invalid",
  "ASHA TESTPERSON",
  "1 Sample Street, Testville 000000",
  "Example Mutual Fund",
  "Folio No: 1234567 / 89 | PAN: ZZZZZ9999Z | KYC: OK PAN: OK",
  "ASHA TESTPERSON",
  `X1-Example Flexi Cap Fund - Direct Plan - Growth - ISIN: ${ISIN_A} Registrar : CAMS`,
  "Opening Unit Balance: 0.000",
  "10-Jan-2025 | Purchase | 1,000.00 | 10.000 | 100.0000 | 10.000",
  "Closing Unit Balance: 10.000 | NAV on 28-Nov-2026: INR 130.0000 | Total Cost Value: 1,000.00 | Market Value on 28-Nov-2026: INR 1,300.00",
);

const pdfFile = async (texts: FixtureText[], password?: string) =>
  new File([new Uint8Array(await buildPdf([texts], { password }))], "cas.pdf", {
    type: "application/pdf",
  });

describe("ImportPage: statements", () => {
  it("asks for a protected CAS's password, again when wrong, then reviews its folio", async () => {
    const { sync, saved } = fakeSync([], universes);
    const screen = await mount(sync, <ImportPage />);
    await screen
      .getByLabelText("Choose a file")
      .upload(await pdfFile(CAMS, "TEST1234Z"));

    const field = screen.getByLabelText("PDF password");
    await expect.element(field).toHaveFocus();
    await field.fill("WRONG");
    await screen.getByRole("button", { name: "Open" }).click();
    await expect
      .element(screen.getByText(/That password doesn't open this PDF/))
      .toBeVisible();
    // Emptied as it was sent: the page never keeps the password.
    await expect.element(field).toHaveValue("");

    await field.fill("TEST1234Z");
    await screen.getByRole("button", { name: "Open" }).click();
    await expect
      .element(screen.getByText(/Example Flexi Cap Fund/).first())
      .toBeVisible();
    await expect
      .element(screen.getByText(/Who is "ASHA TESTPERSON"\?/))
      .toBeVisible();
    expect(screen.container.innerHTML).not.toContain("TEST1234Z");
    expect(saved()).toEqual([]);
  });

  it("refuses a PDF that isn't a statement it knows", async () => {
    const { sync, saved } = fakeSync([], universes);
    const screen = await mount(sync, <ImportPage />);
    await screen
      .getByLabelText("Choose a file")
      .upload(await pdfFile(page("Quarterly newsletter", "Nothing to see")));
    await expect
      .element(screen.getByText(/isn't a statement the app can read/))
      .toBeVisible();
    await expect.element(screen.getByLabelText("Choose a file")).toBeEnabled();
    expect(saved()).toEqual([]);
  });

  it("reviews a recognised broker CSV, and names a bank one it can't import yet", async () => {
    const { sync, saved } = fakeSync([], universes);
    const screen = await mount(sync, <ImportPage />);
    await screen
      .getByLabelText("Choose a file")
      .upload(
        new File(
          ["Instrument,Qty.,Avg. cost,LTP\r\nTESTCO,10,100.00,120.00\r\n"],
          "holdings.csv",
        ),
      );
    await expect.element(screen.getByText("TESTCO").first()).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Import 1 row" }))
      .toBeEnabled();

    await screen
      .getByLabelText("Choose a different file")
      .upload(
        new File(
          ["Date,Narration,Debit,Credit\r\n01/04/2026,Tea,10.00,\r\n"],
          "bank.csv",
        ),
      );
    await screen.getByLabelText("Date format").selectOptions("DD/MM/YYYY");
    await screen.getByRole("button", { name: "Use these columns" }).click();
    await expect
      .element(screen.getByText(/Read as “Bank statement”/))
      .toBeVisible();
    expect(saved()).toEqual([]);
  });
});
