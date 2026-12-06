# ADR-0089 — Insights card actions and a card index

**Status:** Accepted · 2026-12-06 · issue #227 · builds on [ADR-0017](0017-tap-budgets.md), [ADR-0086](0086-prototype-gaps-closed.md)

## Context

ADR-0086 left #227: every Insights card should lead somewhere (UX principle 8, "fix it
where you see it"), and the "This year" cards sit in one long stack that a phone user has to
scroll through. The issue allowed either a card index or per-card detail views.

## Decision

1. **A card index, not detail views.** A sticky row of chips at the top of Insights, one per
   card (`src/features/insights/card-index.tsx`, `INSIGHT_CARDS`), links to each card's
   anchor. `Card` derives its `id` from its title (`cardId`) and has `scroll-mt` so the
   sticky row doesn't cover the heading. Any card is one tap from the top of Insights, and
   no new routes or duplicated card code are needed. Detail views can come later if a card
   outgrows the stack.
2. **Accounts reads two URL fragments, not query parameters.** `/accounts` is a dynamic
   route, so a `?q=HDFC Bank` would reach the server (and its access log) on every request
   and soft navigation: plaintext user data on a server. A fragment never leaves the browser.
   - `#q=` starts the Accounts search with that text (`searchAccounts(q)`);
   - `#edit=<record id>` opens that record's edit form on mount (`AddAnything startOpen`).
   `Accounts` reads them once, in its initial state (it renders only after unlock, on the
   client). `?bucket=` stays a query parameter: a category name is not user data.
3. **The actions.**
   - Contribution vs growth → the timeline (`/networth`); XIRR → Accounts, where each row's
     transactions sheet holds the money in and out.
   - Concentration: employer, largest stock and each institution → Accounts searched for
     that name.
   - What changed: each bucket line → `/accounts?bucket=…`; "Loans and cards" → the
     `lendingLoans` bucket, where loans and cards are listed.
   - Data hygiene: each row → `/accounts#edit=<id>`, the record's form.
   - Nominal vs real already linked to the timeline; Nominees, Regular vs direct and After
     tax already act inline; Liquidity links to Goals when quick money is earmarked.
4. **Split out.** The keyboard audit (focus trap and return, plus an E2E spec) is #233. The
   real-phone touch and swipe check is the owner's, listed in DEPLOYMENT.md H3. The Home
   outlook line waits until the owner places the Forecast panel in PLAN.md (still unplaced).

## Consequences

- `#q=` leaves a search term (an institution or holding name) in this device's browser
  history, like any search typed into the page; nothing new is stored or synced.
- New deep links into Accounts that carry user text must use a fragment too.
- Under a member's lens, a record that member doesn't own isn't listed, so `#edit=` for it
  opens nothing; switching the lens to Household shows it.
- `Liquidity` moved to `liquidity.tsx` and Accounts' broken rows to `broken-rows.tsx` to
  keep files under 300 lines.
