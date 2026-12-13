# ADR-0112 — Import owner question lists every member, named or not

**Status:** Accepted · 2026-12-13 · issue #288 · amends [ADR-0090](0090-import-resolve-dedupe.md)

## Context

ADR-0090's `Household` listed only members with a `member` profile (a saved display
name). A statement names its investor ("ASHA K"); when that matches nobody, the review asks
**Who is “…”?** from that list. In a household where nobody has answered "What should your
household call you?", the list was empty, the row waited forever and could not be imported.
Even the importer could not pick themself, though `Me` in a spreadsheet already meant them.

## Decision

1. **`Household.members` holds every member**: the importer first, then members with a
   profile, then the ids from `GET /api/households/:id/members` (`useMemberIds`, loaded once
   per page; offline or on failure the list is the importer plus profiles). `name` is
   optional and present only from a profile.
2. **An unnamed member is never matched by name.** `match` skips candidates without a
   name, so an unnamed member is only ever chosen by an explicit answer.
3. **Labels.** The importer without a name shows as "Me"; other unnamed members as
   "A member", numbered "A member (1)", "A member (2)" when there are several. Naming
   them is still the fix the app nudges on Home.

## Consequences

- The question is always answerable: the importer can claim the statement.
- `/members` returns user ids and public keys only (no plaintext); the import page now
  calls it once, which the household panel already does.
- The M6 acceptance spec no longer needs to set a display name first, though it still does.
