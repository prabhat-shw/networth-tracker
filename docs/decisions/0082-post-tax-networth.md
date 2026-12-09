# ADR-0082 — Post-tax net worth: an FY rule table over the tax lots

**Status:** Accepted · 2026-12-06 · issue #28 · builds on [ADR-0063](0063-tax-lots.md), [ADR-0055](0055-networth-lenses-and-rounding.md), [ADR-0071](0071-m5-dashboard-and-goal-maths.md)

## Context

#28 (idea 2 of #14) asks what the household would keep if it sold everything today, after
capital-gains tax. The lots from #26 give cost and date per purchase. Tax law changes by
budget, so the rates must be data, not code. The figure is computed on the device from
decrypted records; nothing new reaches the server.

## Decision

- **Rules are a table keyed by financial year** (`src/domain/tax/rules.ts`, `CAPITAL_GAINS`).
  Each row has the cess, the "specified fund" start date (1 Apr 2023) and, per class, the
  long-term threshold in months, the long and short rates (basis points or `"slab"`), the
  per-person exemption and whether losses may be set off. Rows exist for FY24-25 to FY26-27,
  all with the post-23-Jul-2024 rates: equity 12.5% over ₹1.25 lakh after 12 months, 20%
  short; other assets 12.5% after 24 months, slab short; crypto 30% flat; cess 4%. FY24-25
  uses those rates all year (a sale today is what's estimated). A date past the last row
  uses the latest row and the UI says the table is out of date; a date before the first has
  no estimate.
- **Four classes.** `equity`: listed NSE/BSE shares (also RSUs listed there) and equity
  funds. `debt`: debt funds; lots bought from 1 Apr 2023 are short-term at slab however long
  held (s.50AA). `other`: US shares and RSUs, gold, international and fund-of-fund schemes.
  `vda`: crypto. A fund's class is read from its name with two keyword lists (gold/overseas,
  then debt), equity otherwise. Its AMFI category now comes first ([ADR-0104](0104-amfi-scheme-categories.md)).
- **Per lot, then per person.** Today's value (the price's, else the manual one) is split
  over the lots by units in bigint, the remainder on the last lot, so the parts add up
  exactly. Equity lots bought by 31 Jan 2018 use `max(cost, min(fmv2018, sale))`. Each lot's
  gain splits by ownership share (`splitByWeight`). Each person nets gains and losses within
  one class and term, never below zero; crypto losses count as zero. The exemption applies
  once per person, so a joint holding gets two. Tax = gain × rate × (1 + cess), rounded
  half-up to the paisa once per person and line (bigint). The household total is the sum of
  people, so every lens is just its members' tax.
- **Slab gains assume 30%**, the top slab, unless a caller passes another. No setting yet.
- **Holdings without lots** are not taxed and are counted. The UI says how many.
- **UI:** a device-wide `Pre-tax · Post-tax (estimate)` toggle (zustand, memory only, off on
  lock), shared by the Home hero (lens-aware figure, "Estimated tax ₹X") and an Insights
  "After tax" card (household, tax by class and term). Every post-tax figure carries a
  caveat: estimate, FY rules used, slab assumption, holdings without lots, not tax advice.
  Home hides the toggle when there are no priced holdings.

## Consequences

- A budget change is one new row in `CAPITAL_GAINS` and a test.
- Not modelled: surcharge, the 87A rebate, set-off across classes or terms, losses carried
  forward, gains already realised this year (which use up the exemption), STT and exit
  loads, and the 23 Jul 2024 mid-year switch. Most of these make the figure a little high.
- Unlisted shares, property, gold held directly, SGBs and bonds aren't taxed by it: they have
  no lots. Interest income is out of scope.
- A fund named oddly can land in the wrong class; its tax then shows under that class on Insights.
