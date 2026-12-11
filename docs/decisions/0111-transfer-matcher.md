# ADR-0111 — Transfer matcher: suggest, the user links

**Status:** Accepted · 2026-12-11 · issue #268 · builds on [ADR-0062](0062-linked-transfers.md), [ADR-0076](0076-transaction-entry.md), [ADR-0110](0110-bank-statement-legs.md)

## Context

A bank statement import (ADR-0110) writes each line as an unlinked leg. Money moved from
savings into an FD or a fund then shows as "withdrawn" on one account and "added" on the
other, so contributions double-count it until the two legs share a `transferId` (ADR-0062).
The M6 brief (item 14) asks for suggested pairs that the user confirms.

## Decision

1. **Pure `suggestTransfers(legs, bankAccounts)`** in `src/domain/transfer-match.ts`. A
   candidate is an unlinked `out` leg on a bank account (asset kind `bankAccount`) and an
   unlinked `in` leg on *another* account (any asset or liability), with the same amount in
   paise, dated at most `TRANSFER_WINDOW_DAYS` = 3 days apart in either direction (an `in`
   dated before the `out` is allowed: statements post on different days).
2. **One-to-one, closest first.** Candidates are ordered by day gap, then the earlier `out`
   leg (date, then id), then the earlier `in` leg (date, then id), and taken greedily so each
   leg is in at most one suggestion. The order is stable, so the same legs always give the
   same suggestions on every device.
3. **Never automatic.** Nothing is written until the user presses Link. `linkTransfer`
   returns both legs unchanged except for one new shared `transferId`. Each leg keeps its own
   date and description (the bank narration); `contributions` already dates a transfer by its
   `out` leg, and `transferIssues` checks kinds, accounts and amounts, not dates.
4. **Where.** An account's transactions sheet shows "Possible transfers" for suggestions
   touching that account (either side), with a Link button per pair
   (`src/features/transactions/transfer-suggestions.tsx`). Once linked, both legs read
   "Transfer to/from …" and the suggestion disappears. Unlinking is the existing edit form:
   change the type to Money in/out (which removes the other side, ADR-0076).

## Consequences

- No "not a transfer" dismissal yet: a wrong suggestion stays until one leg changes. Storing
  a dismissal needs a record (or a field on the leg) and can follow if it proves noisy.
- Only bank `out` legs start a pair, as the brief says. A transfer out of a fund or a loan
  account into a bank is not suggested; it can still be entered by hand.
- The greedy pick can miss a better global pairing when several same-amount legs crowd one
  window. The user sees each pair before linking, so a wrong pair is not written.
- Rejected: auto-linking on import (the brief forbids it); matching on narration text
  (bank narrations vary too much, and amount + date is what the brief asks for).
