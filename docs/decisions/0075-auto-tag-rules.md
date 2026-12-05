# ADR-0075 — Auto-tag rules

**Status:** Accepted · 2026-12-05 · issue #197 · implements [ADR-0071](0071-m5-dashboard-and-goal-maths.md) §5, builds on [ADR-0074](0074-allocation-editor-and-bulk-tagging.md)

## Context

PLAN.md §1.1 wants rules such as "all NPS → Retirement", so that records don't have to be
tagged by hand. ADR-0071 §5 put the rule on the goal it feeds, with no new record type. It
said the rule would go "in the same schema version as" the current SIP. But goal v2 has
already shipped, and its schema is strict, so a v2 build would read a v2 goal that carries a
rule as `invalid`.

## Decision

1. **Goal schema v3** adds an optional `autoTag: { kinds[], instrumentCodes[], bps }`, and v2
   upgrades unchanged. Older builds show a v3 goal as "needs a newer app version" and never
   overwrite it (ADR-0051). A rule needs at least one kind or code, and `bps` runs from 1 to
   10 000. Kinds are plain strings, so a kind added by a newer build doesn't invalidate the
   goal.
2. **Matching** (`src/domain/goals/auto-tag.ts`). A rule matches an asset or liability on
   its `kind`, or on its instrument code, with the code compared trimmed and
   case-insensitively. `matchRules` takes the rules by goal priority, keeping list order for
   ties, and gives each matching goal its share. A later rule gets only what is left under
   100%, and a rule that would get nothing is skipped.
3. **Rules touch only untagged records.** `autoTags` returns nothing for a record that
   carries any tag, whether percent or fixed. A rule never rewrites, tops up or removes an
   existing tag, and it never writes anything without a user action.
4. **Pre-fill in the account form.** For a new record, or an edited one with no tags, the
   form shows the matching rules' tags as ordinary rows, with the note "Pre-filled by your
   goal rules". The tags follow the kind and the instrument picked until the member changes
   a tag. After that the member's choice holds, including removing every tag. The tags are
   saved only when the member saves. If an untagged record is saved with its pre-filled tags
   removed, they come back the next time that record is edited, still removable.
5. **Bulk apply.** The untagged view (`/accounts?untagged=1`) offers "Apply rules to N
   untagged accounts" when rules match records with no tags. The writes happen only after
   the member confirms, then each record is saved as an ordinary edit, so sync carries it.
   Partly tagged records stay in the per-row "Tag to…" flow (ADR-0074 §4).
6. **Editing a rule** happens in the goal form, under "Auto-tag rule (optional)". The member
   picks kinds from the catalogue, types instrument codes (AMFI code or ticker) on one line,
   and sets a share. Duplicate codes are dropped.
7. **One record by name** ("this FD → Emergency") is not a rule. The account's own tag
   already does that.

## Consequences

- Unallocated can reach zero through a rule, and a second member sees the rule (on the goal)
  and its tags (on the records) after sync.
- The editor's amber remainder chip still uses the "same kind tagged elsewhere" signal
  (ADR-0074 §3). Changing it to "a rule matches" is a small follow-up if the owner wants it.
- Every member's devices need the v3 build before they can edit a goal that has a rule.
  Until then, that goal reads as "needs a newer app version" on their devices.
