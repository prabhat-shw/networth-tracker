// Insights snapshot cards (#200, UX.md §3.10): each renders from today's shape, or fails alone.
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import type { Holding } from "@/domain/insights/shape";
import type { SnapshotData } from "@/domain/records/snapshot";
import { Liquidity } from "./liquidity";
import {
  CardBoundary,
  Concentration,
  Hygiene,
  MonthChanges,
} from "./snapshot-cards";

const LAKH = 1_00_000_00;
const TODAY = "2026-12-05";
let n = 0;
const h = (
  over: Partial<Holding> & Pick<Holding, "kind" | "value">,
): Holding => ({
  id: `h${++n}`,
  name: over.kind,
  asOf: "2026-12-01",
  earmarked: 0,
  ...over,
});

const household = [
  h({ kind: "realEstate", name: "Flat", value: 70 * LAKH, asOf: "2026-07-05" }),
  h({
    kind: "bankAccount",
    name: "HDFC savings",
    value: 5 * LAKH,
    institution: "HDFC Bank",
    earmarked: 2 * LAKH,
  }),
  h({ kind: "epf", name: "EPF", value: 15 * LAKH, institution: "Acme" }),
  h({
    kind: "rsu",
    name: "Acme RSU",
    value: 10 * LAKH,
    institution: "Acme",
    instrument: "us:ACME",
  }),
];

const point = (date: string, cash: number, liabilities = 0): SnapshotData => ({
  date,
  household: { assets: cash, liabilities, net: cash - liabilities },
  members: {},
  formerMembers: { assets: 0, liabilities: 0, net: 0 },
  buckets: { cashBank: cash },
  stale: false,
});

function Boom(): never {
  throw new Error("broken");
}

describe("Insights snapshot cards", () => {
  it("draws the liquidity ladder with the earmark foot-note", async () => {
    const screen = await render(<Liquidity holdings={household} />);
    await expect.element(screen.getByText("Reachable today")).toBeVisible();
    await expect.element(screen.getByText("Within a month")).toBeVisible();
    await expect.element(screen.getByText("Illiquid")).toBeVisible();
    await expect
      .element(screen.getByText(/₹2,00,000 of the ₹15,00,000 you can reach/))
      .toBeVisible();
  });

  it("flags one employer behind several holdings", async () => {
    const screen = await render(<Concentration holdings={household} />);
    await expect.element(screen.getByText("Acme: 25%")).toBeVisible();
    await expect
      .element(screen.getByText(/several bets on one company/))
      .toBeVisible();
    await expect
      .element(
        screen
          .getByRole("list", { name: "By institution" })
          .getByText("HDFC Bank"),
      )
      .toBeVisible();
    await expect
      .element(screen.getByText(/₹70,00,000 has no institution/))
      .toBeVisible();
    // Each name opens Accounts searched for it (#227).
    await expect
      .element(screen.getByRole("link", { name: "HDFC Bank" }))
      .toHaveAttribute("href", "/accounts#q=HDFC%20Bank");
    await expect
      .element(screen.getByRole("link", { name: "Acme: 25%" }))
      .toHaveAttribute("href", "/accounts#q=Acme");
  });

  it("ranks stale values and says who can fix them", async () => {
    const screen = await render(<Hygiene holdings={household} today={TODAY} />);
    await expect.element(screen.getByText("Flat")).toBeVisible();
    await expect
      .element(screen.getByText(/153 days ago. Only you can update it/))
      .toBeVisible();
    await expect.element(screen.getByText("70% of assets")).toBeVisible();
    const flat = household.find((x) => x.name === "Flat");
    await expect
      .element(screen.getByRole("link", { name: "Flat" }))
      .toHaveAttribute("href", `/accounts#edit=${flat?.id}`);
  });

  it("lists this month's moves, or asks to come back", async () => {
    const screen = await render(
      <MonthChanges
        series={[
          point("2026-11-01", 10 * LAKH, 4 * LAKH),
          point(TODAY, 8 * LAKH, 1 * LAKH),
        ]}
        today={TODAY}
      />,
    );
    await expect.element(screen.getByText("+₹1,00,000")).toBeVisible();
    await expect.element(screen.getByText("▲ +₹3,00,000")).toBeVisible();
    await expect.element(screen.getByText("▼ −₹2,00,000")).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Loans and cards" }))
      .toHaveAttribute("href", "/accounts?bucket=lendingLoans");
    await expect
      .element(screen.getByRole("link", { name: "Cash & Bank" }))
      .toHaveAttribute("href", "/accounts?bucket=cashBank");

    const early = await render(
      <MonthChanges series={[point("2026-11-20", LAKH)]} today={TODAY} />,
    );
    await expect
      .element(early.getByText(/you'll have from 20 Dec 2026/))
      .toBeVisible();
  });

  it("shows an inline alert on a card that fails, and only there", async () => {
    const screen = await render(
      <>
        <CardBoundary title="Concentration">
          <Boom />
        </CardBoundary>
        <CardBoundary title="Liquidity ladder">
          <Liquidity holdings={household} />
        </CardBoundary>
      </>,
    );
    await expect
      .element(
        screen
          .getByRole("region", { name: "Concentration" })
          .getByRole("alert"),
      )
      .toBeVisible();
    await expect
      .element(screen.getByText(/couldn't be worked out/))
      .toBeVisible();
    await expect.element(screen.getByText("Reachable today")).toBeVisible();
  });
});
