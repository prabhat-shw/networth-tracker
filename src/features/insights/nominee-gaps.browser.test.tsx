// Nominee gap alerts (#31): the Insights card ranks un-nominated assets and dismisses per asset;
// the Accounts chip follows the same dismissals.
import { afterEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import type { Holding } from "@/domain/insights/shape";
import {
  NOMINEE_DISMISSED_KEY,
  NomineeChip,
  NomineeGaps,
} from "./nominee-gaps";

const LAKH = 1_00_000_00;
const h = (id: string, name: string, value: number, more = {}): Holding => ({
  id,
  name,
  kind: "bankAccount",
  value,
  asOf: "2026-12-01",
  earmarked: 0,
  ...more,
});

const holdings = [
  h("fd", "SBI FD", 4 * LAKH, { kind: "fixedDeposit" }),
  h("sb", "HDFC savings", 6 * LAKH),
  h("mf", "Index fund", 10 * LAKH, { kind: "mutualFund", nominated: true }),
  h("cash", "Cash at home", LAKH, { kind: "cash" }),
];

afterEach(() => localStorage.clear());

describe("NomineeGaps", () => {
  it("lists un-nominated assets largest first, with the total", async () => {
    const screen = await render(<NomineeGaps holdings={holdings} />);
    await expect
      .element(screen.getByText(/has no nominee recorded/))
      .toBeVisible();
    await expect.element(screen.getByText("₹10,00,000")).toBeVisible();
    const items = screen.getByRole("listitem").elements();
    expect(items[0]?.textContent).toMatch(/HDFC savings/);
    expect(items[1]?.textContent).toMatch(/SBI FD/);
    expect(items).toHaveLength(2);
    await expect
      .element(screen.getByText(/₹6,00,000 · 29% of assets/))
      .toBeVisible();
  });

  it("dismisses one asset, remembers it, and can show it again", async () => {
    const screen = await render(<NomineeGaps holdings={holdings} />);
    await screen.getByRole("button", { name: "Dismiss HDFC savings" }).click();
    await expect
      .element(screen.getByText(/1 dismissed on this device/))
      .toBeVisible();
    expect(screen.getByText("HDFC savings").elements()).toHaveLength(0);
    expect(
      JSON.parse(localStorage.getItem(NOMINEE_DISMISSED_KEY) ?? ""),
    ).toEqual(["sb"]);

    await screen.getByRole("button", { name: "Show again" }).click();
    await expect.element(screen.getByText("HDFC savings")).toBeVisible();
  });

  it("says so when nothing is missing", async () => {
    const screen = await render(
      <NomineeGaps holdings={[h("a", "A", LAKH, { nominated: true })]} />,
    );
    await expect
      .element(screen.getByText(/Every asset that can take a nominee/))
      .toBeVisible();
  });
});

describe("NomineeChip", () => {
  const asset = { kind: "stock" as const, includeInNetWorth: true };

  it("badges an un-nominated asset until it is dismissed", async () => {
    const screen = await render(
      <NomineeChip id="s1" asset={asset} value={LAKH} />,
    );
    await expect.element(screen.getByText("No nominee")).toBeVisible();

    localStorage.setItem(NOMINEE_DISMISSED_KEY, '["s2"]');
    const other = await render(
      <NomineeChip id="s2" asset={asset} value={LAKH} />,
    );
    expect(other.container.textContent).toBe("");
  });

  it("stays quiet once a nominee is named", async () => {
    const screen = await render(
      <NomineeChip id="s3" asset={{ ...asset, nominees: [{}] }} value={LAKH} />,
    );
    expect(screen.container.textContent).toBe("");
  });
});
