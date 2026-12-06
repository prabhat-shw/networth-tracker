# ADR-0090 — Resolve and dedupe imported drafts

**Status:** Accepted · 2026-12-06 · issue #222 (part 3 of #190) · builds on [ADR-0088](0088-interim-spreadsheet-rows.md), [ADR-0054](0054-typed-records-and-member-profiles.md)

## Context

#220 turns each interim-spreadsheet row into a draft that still names its owners and goal
as written. Before the review screen (#223) can write anything, those names must become
member and goal ids, the schema must have its say, and a second import of the same file must
not create a second copy of every holding. M6's CAS/CSV imports need the same dedupe.

## Decision

1. **`src/domain/import/`, pure.** It takes an `ImportDraft` (the interim `HoldingDraft`
   satisfies it structurally), so the domain never imports a parser.
2. **Names match exactly, after case, spacing and NFKC.** `Me` is the importing member.
   One match → matched; none → `unknown`; several → `ambiguous` with the candidate ids. No
   prefixes, initials or fuzzy matching: an unmatched name is asked about, never guessed.
3. **Answers come back in.** `resolveDraft(draft, household, answers)`: an owner answer must
   be a member's id; a goal answer is trusted, since the review may have just created that
   goal. An unknown goal is "offer a new goal".
4. **A goal earmarks 100%** of the record (`percent`, 10 000 bps): the template has one
   goal column and no split.
5. **Dry run.** The record is built as the add form builds it (`includeInNetWorth: true`,
   no tags) with placeholder ids for anything unresolved, and `prepareWrite` runs on it.
   Its issues (paths and rules, never values) are the row's reasons; issues on a field
   already listed in `missing` are dropped, since review asks for that field anyway. A row
   is `ready` when every name is matched, nothing is missing and the dry run passed.
6. **Fingerprint** (`dedupe.ts`): type + kind + instrument (source, code in upper case) for
   a priced holding; else type + kind + name + institution, counterparty or beneficiary,
   normalised as in 2. Only live, readable records (`existingOf(typed)`) are matched.
7. **Plan per row:** no match → `create`; several → `ask`; an earlier row of the same import
   with the same fingerprint → `skip` (`repeat`); the app's `asOf` later than the file's →
   `skip` (`older`); otherwise the file's **filled-in keys** (value, as of, the kind columns
   the file had, notes) go over the existing record — if nothing changes, `skip`
   (`unchanged`), else `update` with its own dry run. Owners, goals, tags, nominees,
   institution and any choice the parser only defaulted stay as the app has them: the app
   is where joint shares and earmarks are edited.

## Consequences

- Re-importing the same file plans only skips (tested end to end from a workbook).
- Two genuinely separate holdings with the same kind, name and institution (two FDs both
  called "SBI FD") collapse into one; review shows "same as row N" and a rename fixes it.
- #223 shows `unknown`/`ambiguous` owners, new goals, `missing`, `issues` and each plan,
  creates any new goal first, then re-resolves with the answers before writing.
- Updates never change ownership; a change of owners is made in the app.
