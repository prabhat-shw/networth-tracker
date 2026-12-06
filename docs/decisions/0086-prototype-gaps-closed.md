# ADR-0086 — Prototype gaps closed out; institution suggestions

**Status:** Accepted · 2026-12-06 · issue #34 · builds on [ADR-0017](0017-tap-budgets.md), [ADR-0072](0072-home-dashboard.md), [ADR-0073](0073-goal-status-and-detail.md)

## Context

#34 listed nine gaps left in `docs/ux/prototype.html` after the tap-budget pass (PR #17).
The M5 brief says #34 is reviewed at the end: items the M5 screens already do are ticked, the
rest go to M8's polish or are closed. Several gaps were artefacts of a static prototype.

## Decision

1. **Done by the real app.**
   - Home fits one phone screen, with the top nudge plus "N more" (#194, ADR-0072).
   - Desktop has a goal-detail screen at `/goals/[id]` (#195, ADR-0073).
   - Saving adds the record to the list, and edits re-render every chart and card: records
     persist and every view derives from them on read.
   - Accounts rows delete, through the record form's confirmed Delete.
2. **Closed as not applicable.** "SIP ≥ required marks On track without the probability
   model": M5's status is deterministic (ADR-0071 §3). Goal odds belong to the Forecast panel,
   which the owner has not placed yet.
3. **Fixed here: institutions are remembered.** The Institution field suggests the names the
   household already typed on its assets and liabilities (`knownInstitutions` in
   `src/domain/records/institutions.ts`: most used first, case and spacing merged, at most 50).
   It is a `<datalist>` built from the decrypted records in memory. The field sets
   `autoComplete="off"`, so the browser keeps no plaintext copy in its form history. Nothing
   new is stored or synced.
4. **UX.md §3.2** now describes the shipped nudges: the phone shows one plus "N more", and
   each nudge has its action. The hero's outlook line waits for Forecast.
5. **To M8 (#227):** actions on every Insights card, reaching "This year" cards without a
   long scroll, a real-phone check of touch and swipe, a dialog focus-trap audit (UX §9), and
   the outlook line once Forecast is placed.

## Consequences

- #34 closes. The prototype stays a historical reference, and the real screens are now the
  spec for what they cover.
- Suggestions appear only for names this household typed; a shared bank list is not wanted
  (it would ship a list nobody needs, and typing stays free text).
