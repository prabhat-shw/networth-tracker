# ADR-0077 — Insights "This year": bridge, XIRR, nominal vs real

**Status:** Accepted · 2026-12-05 · issue #199 · implements [ADR-0071](0071-m5-dashboard-and-goal-maths.md) §7, builds on [ADR-0062](0062-linked-transfers.md), [ADR-0070](0070-daily-snapshots.md), [ADR-0076](0076-transaction-entry.md)

## Context

UX.md §3.10 and §11.1–11.3 ask for three cards on Insights: contribution vs growth, XIRR
beside declared rates, and nominal vs real. They need history, and that comes only from the
daily snapshots (ADR-0070) and the transactions the user records (ADR-0076). A snapshot
stores totals per lens and Household totals per bucket, but no per-account values.

## Decision

1. **Window.** The window opens at the first snapshot dated on or after one year before
   today, and closes at today's live figure. The cards stay in a "come back later" state
   until the opening point is **two months old** (UX §3.10's empty state), and they say the
   date they'll be ready. Flows count from the day after the opening date to today, so a flow
   on the opening day is already in the opening value.
2. **Household only.** Snapshots keep per-bucket totals for Household alone, so the cards
   ignore the lens and say "Household". Member lenses need per-member buckets in the snapshot,
   which would be a later schema change.
3. **Bridge** (§11.1): start + added − withdrawn + growth = end, exact to the paisa. Added and
   withdrawn come from `contributions()` in the Household lens, which skips linked transfers.
   Growth is the remainder, so it includes the revaluation of anything that has no
   transactions. Loan EMIs aren't split into principal and interest: legs are whatever the
   user records.
4. **XIRR** (`src/domain/insights/xirr.ts`). Solved by bisection between −99.9999% and
   +1,000,000% on a 365-day year, which matches a spreadsheet's `XIRR()`. It returns `null`,
   never NaN, for fewer than two flows, flows all on one side, flows all on one day, or no
   sign change. **Portfolio** means the cashBank, deposits, investments and retirement
   buckets. **Investments** is the bucket. Property, valuables, insurance and lending are
   left out (§11.2). A transfer inside a bucket set isn't a flow, a transfer across its edge
   is, and a broken transfer counts nowhere. The per-class rows that §11.2 sketches (equity
   MF, US RSU) need per-account opening values that snapshots don't keep, so for now the
   finest split is the Investments bucket.
5. **Declared-rate kinds** (EPF, PPF, NPS, SSY) are listed apart, in muted italic, with
   their value and no solved figure. The records hold no stated rate (PPF and EPF have no
   rate field), so no rate is shown until a dated rate table exists. #28's FY-keyed table is
   the natural home for it. NPS is labelled as following its fund.
6. **Nominal vs real** (§11.3). Today's figure is deflated to the opening date at 8%
   (ADR-0014) over the window's 365-day years and rounded once. The card names the real
   gain and the inflation part in rupees. Net worth's CAGR is shown with "new savings
   included", because it isn't an investment return.
7. **Screen.** `/insights` shows the "This year" panel, and Home links to it. The Forecast
   panel and its This year | Forecast switch wait until the owner places Forecast (M5 brief,
   out of scope). Drift, liquidity, concentration, loan burn-down and what changed are #200.

## Consequences

- The cards work from the first two months of snapshots, and they get better as users
  record transactions or as M6's import adds them.
- Adding per-member buckets, or per-account values, to snapshots would unlock lens-aware
  cards and per-class XIRR. Either is a snapshot schema v2.
