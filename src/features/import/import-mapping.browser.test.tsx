// Column mapping step (#263, ADR-0108): an unknown CSV header is mapped once, with a
// preview and the date format, saved on this device, recognised next time and forgettable.
// Synthetic rows only (ADR-0098 §11).
import { beforeEach, describe, expect, it } from "vitest";
import { fakeSync, mount } from "@/features/add/test-sync";
import { universes } from "@/parsers/cas/cas-fixture";
import { ImportPage } from "./import-page";
import { SAVED_MAPPINGS_KEY } from "./saved-mappings";

const CSV = [
  "Sample Bank Ltd",
  "Account,XXXX1234",
  "When,What,Out,In,Left",
  "01/04/2026,Opening,,,1000.00",
  "02/04/2026,Coffee,120.00,,880.00",
  "03/04/2026,Salary,,5000.00,5880.00",
  "04/04/2026,Rent,2000.00,,3880.00",
].join("\r\n");

const file = () => new File([CSV], "bank.csv", { type: "text/csv" });

describe("ImportPage: column mapping", () => {
  beforeEach(() => localStorage.removeItem(SAVED_MAPPINGS_KEY));

  it("maps an unknown header once, then recognises it, until forgotten", async () => {
    const { sync, saved } = fakeSync([], universes);
    const screen = await mount(sync, <ImportPage />);
    await screen.getByLabelText("Choose a file").upload(file());

    await expect
      .element(screen.getByRole("heading", { name: "Match the columns" }))
      .toHaveFocus();
    await expect
      .element(screen.getByText("Choose what this file is."))
      .toBeVisible();
    // The widest row is taken as the header, past the preamble.
    await expect.element(screen.getByLabelText("Header row")).toHaveValue("2");

    await screen
      .getByLabelText("What is this file?")
      .selectOptions("Bank statement");
    await screen
      .getByLabelText("Date", { exact: true })
      .selectOptions("A · When");
    await screen.getByLabelText("Narration").selectOptions("B · What");
    await screen.getByLabelText("Debit (money out)").selectOptions("C · Out");
    await screen.getByLabelText("Credit (money in)").selectOptions("D · In");
    const use = screen.getByRole("button", { name: "Use these columns" });
    await expect.element(use).toBeDisabled();
    await expect
      .element(screen.getByText("Choose the date format."))
      .toBeVisible();
    await screen.getByLabelText("Date format").selectOptions("YYYY-MM-DD");
    await expect
      .element(screen.getByText("Not YYYY-MM-DD").first())
      .toBeVisible();
    await screen.getByLabelText("Date format").selectOptions("DD/MM/YYYY");
    await expect.element(screen.getByText("Coffee")).toBeVisible();
    // Three rows, not the fourth.
    expect(screen.getByRole("table").element().textContent).not.toContain(
      "Rent",
    );
    await use.click();

    await expect
      .element(screen.getByText(/There's no bank account/))
      .toBeVisible();
    const stored = localStorage.getItem(SAVED_MAPPINGS_KEY) ?? "";
    expect(stored).toContain('"preset":"bank"');
    expect(stored).not.toMatch(/Coffee|When|XXXX1234/);

    // Recognised: no step this time.
    await screen.getByLabelText("Choose a file").upload(file());
    await expect
      .element(screen.getByText(/There's no bank account/))
      .toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "Match the columns" }))
      .not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Choose another file" }).click();
    await screen.getByRole("button", { name: "Forget them" }).click();
    expect(localStorage.getItem(SAVED_MAPPINGS_KEY)).toBeNull();
    await screen.getByLabelText("Choose a file").upload(file());
    await expect
      .element(screen.getByRole("heading", { name: "Match the columns" }))
      .toBeVisible();
    expect(saved()).toEqual([]);
  });
});
