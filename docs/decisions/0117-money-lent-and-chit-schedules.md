# ADR-0117 — Money lent interest and chit schedules

**Status:** Accepted · 2026-12-13 · issue #299 · builds on [ADR-0113](0113-m7-estimated-values.md) §2–3, §6, §8 and [ADR-0115](0115-accrual-rules.md)

## Context

Money lent and chit funds follow a schedule the user already typed (rate, instalment, months)
but go stale like any manual value. ADR-0113 fixed the shape (base = the record's `value` on
`asOf`, flows = legs, optional fields only); this ADR fixes the rules the code follows.

## Decision

1. **Money lent grows from its base on `asOf`.** The whole typed `value` is the principal
   (interest earned before `asOf` is in it, as ADR-0113 §2 says for every base). Interest runs
   at `interestBps` a year on the anniversary-month clock of ADR-0115 (`interestMicro`),
   counted to today. There is no stop at `expectedBy`: a late loan keeps earning.
2. **`compounding`** (optional): `simple` when blank, or `yearly`, where the interest due joins
   the principal, to the paisa, on each yearly anniversary of `asOf`. The record has no start
   date, so `asOf` is the clock: re-typing the value restarts the year.
3. **A repayment (`out` leg) settles interest due first, then principal.** That is how Indian
   lenders and courts apportion part payments. `in` legs (more money lent) add to principal.
   The amount owed never goes below ₹0. A local loop over `interestMicro` does this, not
   `grow()`, which takes every flow out of the balance and has no "interest first" rule.
4. **No rate:** with no `interestBps` and no leg since `asOf`, the value stays manual. With legs,
   the estimate is the typed value less repayments.
5. **Chit before its prize:** one `instalment` is assumed paid on each monthly anniversary of
   `asOf`, so the value is `value + n × instalment` for `n` whole months, capped where paid
   months reach `monthsTotal`. A finished chit stays manual.
6. **The prize** (`prizeMonth`, optional `prizeAmount`): once `monthsPaid + n` reaches
   `prizeMonth`, the estimate stops and the typed value stands (manual). The prize sits in
   whichever account received it; the remaining instalments as a liability item are #315, which
   reads `prizeAmount`. `prizeMonth` can't be past `monthsTotal`.
7. **`basis: "schedule"`** on the `estimated` valuation for both kinds; the caption reads
   "estimated from schedule to <date>": today for money lent, the last instalment for a chit.

## Consequences

- No schema migration: three optional fields (`compounding`, `prizeMonth`, `prizeAmount`).
- After the prize month a stale base reappears until the user types the value again; #315 adds
  the liability, and the revalue habit covers the asset.
- Rejected: `grow()` with no steps (principal-first repayments understate the interest
  owed), and anchoring yearly compounding on `expectedBy` (it is a due date, not a start).
