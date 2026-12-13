# ADR-0115 — Accrual rules per kind

**Status:** Proposed · 2026-12-13 · issue #296 · builds on [ADR-0113](0113-m7-estimated-values.md), [ADR-0114](0114-dated-rate-table.md)

## Context

ADR-0113 says each kind grows from its base "the way that scheme does". This records how,
for the eight kinds in #296. Wiring into `valuation()` and the screens is #306.

## Decision

1. **Entry point:** `accrue(data, legs, today)` in `src/domain/estimates/accrual.ts` returns
   `{ value, through, carried }`, or `null` when the kind isn't accrued, a required field is
   missing, `today` is before `asOf`, or the rate table has no rate.
2. **Integer maths:** interest builds up in micro-paise (`bigint`, rounded half-up at each
   step) and is rounded once, at its credit. Time runs in months on the instrument's own
   anniversaries (`k + d/D`), so a full month, quarter or year earns exactly its share of
   the yearly rate, leap years included. Partial periods count by days.
3. **PPF and SSY** (`monthly.ts`): each whole month earns rate ÷ 12 on its lowest balance
   between the close of the 5th and the month's end. A deposit by the 5th counts from its
   month, and a withdrawal counts in its own month. The year's interest is credited on 31
   March, rounded to the rupee, and earns from April. The current year's earned interest is
   in the value, uncredited. SSY stops at `maturityDate`, and PPF goes on (extensions).
4. **EPF:** the same loop, on the balance at the month's start. A contribution counts from
   the next month (EPF Scheme para 60), and a withdrawal stops earning in its own month.
   Credited on 31 March, to the rupee.
5. **The base's own month:** the balance before `asOf` is unknown, so the base month earns
   only if `asOf` is on or before its cut-off (the 5th for PPF/SSY, the 1st for EPF). The
   next saved passbook figure corrects the gap.
6. **FD:** needs `interestBps` and `startDate`. A cumulative FD compounds quarterly from
   `startDate`. A payout FD (monthly, quarterly or yearly) stays at its principal plus the
   interest since its last payout. Growth stops at `maturityDate` unless `autoRenew` is set,
   in which case it continues at the same rate.
7. **RD:** needs `interestBps` and `startDate`. An instalment is assumed paid on each monthly
   anniversary after `asOf` until maturity, with quarterly compounding. This is the
   exception to ADR-0113 §3: the schedule is known, so legs aren't required.
8. **NSC and KVP:** compound yearly from `startDate` to `maturityDate`. KVP's stated rate
   gives ₹2,001.12 per ₹1,000 at 115 months, against the scheme's ₹2,000 (0.06%). **SCSS**
   pays out on 1 Apr, 1 Jul, 1 Oct and 1 Jan, so its value is the principal plus interest
   since the last of those dates. All three use the stored rate, or else the table's rate
   on `startDate` (`asOf` for SCSS).
9. **Legs:** only PPF, SSY and EPF read them. The other kinds are one deposit or a fixed
   instalment, so a leg on them doesn't change the estimate.

## Consequences

- Each value is reproducible from the record and the rate table alone, and is tested
  against hand-computed examples (with decimal checks in the PR).
- Known gaps: KVP's 0.06%, a matured FD without `autoRenew` holding still, and TDS ignored
  (a gross figure). PPF/SSY rounding to the rupee is assumed from passbook practice, so the
  owner should compare one estimate against a real passbook after #306.
- Rejected: day-count interest for whole periods (leap years skew yearly compounding);
  floating-point growth (money is never a float).
