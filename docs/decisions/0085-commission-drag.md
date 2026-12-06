# ADR-0085 — Commission drag (regular vs direct)

**Status:** Accepted · 2026-12-06 · issue #29 · builds on [ADR-0016](0016-features-borrowed-from-other-apps.md), [ADR-0064](0064-prices-and-valuation.md), [ADR-0071](0071-m5-dashboard-and-goal-maths.md) §8

## Context

ADR-0016 accepted Empower's fee analyser, made Indian, as #29: "your regular plans have cost
₹X so far". ADR-0071 §8 settled that the drag is computed "since we have prices", because the
server keeps AMFI files only from M4's first ingest (400 days at most, `RETENTION_DAYS`). The
device caches only today's file. Asking the server for a NAV on a purchase date would tell it
when the household bought something, which [ADR-0005](0005-public-price-feeds.md) forbids in spirit.

## Decision

1. **Pairing from names.** `directTwins(universe)` (`src/domain/insights/commission-drag.ts`)
   normalises every AMFI name (lower case, punctuation out, the words direct / regular / plan /
   option dropped). A name without "direct" whose key matches a direct name is its regular
   twin, which covers AMFI's three styles (`… - Regular Plan - Growth`, `… - Growth` with no
   plan word, `… - Growth Option - Regular Plan`). Two direct codes for one key: the lowest
   wins. Options never cross (Growth ≠ IDCW).
2. **Which funds.** A `mutualFund` in net worth, priced from `amfi`, whose form says regular
   or whose code has a direct twin. The code outranks the form field.
3. **One fixed baseline request.** The route gains `date = oldest`: the oldest stored file of
   that kind, `private, no-cache` (it moves as retention prunes). Insights fetches
   `/api/prices/universe/amfi/oldest` once: the whole public universe, the same bytes for
   everyone, naming no fund and no date.
4. **Maths.** With NAV pairs R₀, D₀ (baseline) and R₁, D₁ (today), the direct plan's growth
   relative to the regular one is `k = (D₁/D₀)/(R₁/R₀)` over `T` days, a float64 factor. A
   lot bought on or before the baseline gets `k`; a lot bought later gets `k^(d/T)` for its
   `d` days held (the expense-ratio gap is near constant, so it is spread evenly per day). A
   fund without lots counts from the baseline. Drag per lot = today's value × (factor − 1),
   summed, rounded half-up to the paisa once per fund (ADR-0071 §3).
5. **Honest gaps.** Under 30 days of history → "come back from <date>". A regular fund with
   no twin, or a zero/missing NAV in either file, is counted as "not compared", never zero.
   No regular fund → "nothing to compare". The card says it starts at the baseline date and
   is an estimate before tax and exit load.
6. **Where it shows.** A "Regular vs direct" card on Insights, in its own `CardBoundary`.

## Consequences

- One more fixed public request on Insights (~the size of a day's AMFI file); no new table,
  no record change, no per-holding query.
- The figure undercounts for funds held before the server's history: honest, and labelled.
  It grows toward the real number as history accumulates to the 400-day window.
- Follow-ups: a "switch to direct" nudge with exit-load and capital-gains caveats; a stored
  fund category (M6 import) could pair schemes whose names drift between plans.
