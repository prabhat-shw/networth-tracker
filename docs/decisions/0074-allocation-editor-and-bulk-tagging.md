# ADR-0074 — Allocation editor and bulk tagging

**Status:** Accepted · 2026-12-05 · issue #196 · builds on [ADR-0053](0053-goals-and-unallocated.md), [ADR-0073](0073-goal-status-and-detail.md)

## Context

Until #196, the only way to earmark money was the account form's "Tag to goal", and it
was percent only. Fixed earmarks existed in the schema, but nothing could edit them. UX.md
§2.2 asks for three things: an allocation strip on every account row, an editor sheet with
percent sliders or fixed amounts, and a bulk-tagging view reached from Unallocated.

## Decision

1. **Pure editor maths** in `src/domain/allocation-edit.ts`. `readDrafts` turns rows into
   `Allocation`s and returns the first problem it finds: an unreadable number, percent rows
   over 100%, or a total over the value. That last check uses `allocatedPaise`, the same
   function the earmark maths uses. A 0% or ₹0 row is dropped, so sliding a goal to zero
   untags it. Save stays disabled while there is a problem. The record schema checks again
   on write.
2. **The editor uses the household value now**, which means the priced value on read
   (ADR-0068), not the lens share. Percent rows show a 0–100 slider (whole percent) next to
   a text field that takes two decimals. A checkbox switches a row to a fixed amount and
   converts it at today's value.
3. **Remainder chip.** It shows `Unallocated: N% · ₹X`. It turns amber when another record
   of the same kind is tagged and this one is still partly untagged (UX §2.2). This stands
   in for the auto-tag rule signal until #197.
4. **Bulk tagging hands over the whole remainder.** `tagRemainder` keeps a record that has
   only percent tags as percent, so the tags follow the value. Once a fixed amount is
   involved, the goal gets every paisa the other goals don't claim as a fixed amount, so the
   record ends exactly at zero untagged.
5. **Entry points.** The strip on each Accounts row opens the editor (the old "N% tagged"
   column is gone). Goal detail has an "Edit allocation" on each funding row, pre-scoped so
   that goal's row comes first and is added if it is missing. The goals list's Unallocated
   card and goal detail's "Tag more accounts" open `/accounts?untagged=1[&goal=…]`. With
   `goal`, each row also gets a one-tap "Tag to <goal>".
6. **Tags on a deleted goal** are dropped when the editor or bulk tagging rewrites a record.
   They were already counted as Unallocated (ADR-0053).
7. **Goal colours** are the categorical `--chart-N` tokens, assigned by goal order. A
   user-picked colour needs a goal field, so it is deferred.

## Consequences

- Unallocated can reach zero without opening any account form. Sync carries the tags like
  any other record edit, so a second member sees the same allocations.
- The account form still edits percent tags only, and it keeps fixed tags as they are.
