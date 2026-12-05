# ADR-0076 — Transaction entry on an account

**Status:** Accepted · 2026-12-05 · issue #198 · implements [ADR-0071](0071-m5-dashboard-and-goal-maths.md) §6, builds on [ADR-0062](0062-linked-transfers.md)

## Context

XIRR and the contribution-vs-growth bridge (#199) need real cash-flow dates. ADR-0062 gave
the `transaction` record a schema and contribution maths, but no screen wrote one. ADR-0071
§6 kept entry minimal: money in, money out and linked transfers. Lots and the sell flow wait
for M6.

## Decision

1. **Where.** Each Accounts row gets a "Transactions" link, which reads "N transactions"
   once there are some. It opens a sheet with that account's legs, newest first, with ties
   on a date ordered by id so the order is stable. There's no separate account screen yet.
   The sheet is the account's history until one exists.
2. **One form, four types.** The types are Money in, Money out, Transfer to another account
   and Transfer from another account. A transfer's other account is picked from the
   household's readable assets and liabilities. The form can't pick the same account twice.
3. **Transfers are written and deleted as a pair.** `planEntry`
   (`src/domain/transaction-entry.ts`, pure) turns one form entry into the legs to save and
   the ids to remove. A transfer saves an `out` leg and an `in` leg, with equal amounts,
   the same date and description, and one `transferId`. Editing either side rewrites both
   legs and keeps their ids and `transferId`. Changing the type to a plain leg removes the
   other side. Delete removes both sides after the user confirms. Fields the form doesn't
   show (`notes`) are kept.
4. **Partial failure is visible, not hidden.** The two legs are two record writes, and they
   go to the local outbox first. If the second write fails, the form says so. The orphan
   leg then shows as "Transfer (other side missing)", and `transferIssues` (ADR-0062) keeps
   it out of every lens until it's fixed or deleted.
5. **Values don't move.** Recording a leg never changes the account's value (ADR-0062: values
   are entered or priced). The sheet says so in one line, so nobody expects a running
   balance.
6. **Liabilities use the same words.** "Money in" means money enters the record as
   ADR-0062 defines it. Loan-specific wording ("EMI paid") can come with M7's loan
   calculators.

## Consequences

- #199 can compute XIRR and the bridge from real dated flows that the user entered.
- M6's statement import writes the same legs, and its matcher can link two unlinked legs
  into a transfer later.
- The sheet has no bulk entry and no recurring SIPs. Recurring entries are left to M6's
  import or a later issue.
