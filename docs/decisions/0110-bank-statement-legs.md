# ADR-0110 — Bank statements: legs on a picked account

**Status:** Accepted · 2026-12-11 · issue #265 · details [ADR-0098](0098-m6-statement-import.md) §7, §9, uses [ADR-0101](0101-csv-reader-header-presets.md), [ADR-0108](0108-column-mapping-step.md)

## Context

A bank export maps to the `bank` or `bank-signed` layout (ADR-0101, ADR-0108). ADR-0098 says
its rows become legs on an existing bank account the user picks, and its last balance updates
that account's value. The record review (create/update rows) doesn't fit: there is no record
to create, and the export names no account.

## Decision

1. **Pure `src/domain/import/bank.ts`.** `readBankStatement(rows, mapping)` turns each row
   into one leg: debit → `out`, credit → `in` (`bank`), or a signed amount whose sign comes
   from the Dr/Cr column when there is one (`bank-signed`). The description is the narration,
   whitespace collapsed, at most 120 characters. A row with no amount (an opening-balance
   line) is counted, not a leg. A row with a bad date or amount, or with both a debit and a
   credit, is left out, and the review names its line number, never its text.
2. **Closing balance:** the balance on the latest-dated row. Files run oldest-first or
   newest-first: if the first dated row is later than the last, the latest day's *first* row
   is its end, else its last. A negative or unreadable closing balance (an overdraft) is not
   used, because a bank account's value is ≥ 0.
3. **`planBank(statement, account)`:** `newLegs` against the account's own legs (account +
   date + kind + amount + occurrence, ADR-0098 §7), so equal same-day legs import once each
   and a re-import adds none. The value and `asOf` move to the closing balance only when the
   statement's date is the same as or newer than the account's `asOf`. Otherwise the review
   says why.
4. **Screen:** `statementOf` returns `{ ok: true, bank }` for a bank layout (or refuses a file
   with no readable transaction), and `/import` shows `BankStep` (`bank-step.tsx`) in place of
   the review. It lists the household's `bankAccount` records (preselected when there is
   one), and shows "N new transactions (M already in the app)", the balance change or why
   not, and the unreadable lines. "Add N transactions" (or "Update the balance") writes the
   legs, then the account through `useRecordWriter`. With no bank account, it says to add one
   in Accounts first. **It never creates a record.**
5. The import screen's intro and the summary helpers live in `import-done.tsx`, which keeps
   the page under 300 lines.

## Consequences

- XIRR and the Insights flows see bank legs like any other legs. Pairing transfers between
  accounts is #268.
- A statement for the wrong account adds its legs there. They are ordinary transactions and
  can be deleted from the account's sheet.
- Rejected: matching the account by number in the preamble (preamble rows are never kept,
  ADR-0101); creating an account from the file (the brief says pick one).
