# ADR-0091 — Dialog focus: one hook, return to the opener, heading as fallback

**Status:** Accepted · 2026-12-06 · issue #233 · builds on [ADR-0089](0089-insights-card-actions-and-index.md), UX.md §9

## Context

UX §9: a dialog or sheet traps focus and returns it to the element that opened it. The four
modal dialogs (Add anything, Goal allocation, Goal, Transactions) are native `<dialog>`s
opened with `showModal()`, each with its own copy of the open/close effect. The browser gives
the trap, Escape and the scrim, and on close restores focus to whatever held it at
`showModal()`. The audit found three gaps:

1. **Deep links.** `/accounts#edit=<id>` (ADR-0089) opens the form on mount. Nothing was
   focused at `showModal()`, so closing it left focus on the document body.
2. **Openers that unmount.** Saving the first account swaps "Add your first account" for
   "Add" (Home and Accounts); tagging a record removes its row from the bulk-tag list;
   deleting a record or goal removes its row. Focus fell to the body, and the next Tab
   started from the top of the page.
3. **Four copies** of the same effect, each free to drift.

## Decision

1. **`useModal`** (`src/features/dialog/use-modal.ts`) owns the dialog ref, the opener ref,
   the open state and the `showModal()`/`close()` effect. All four dialogs use it.
2. **Every close focuses the opener explicitly** in the `close` event, so a dialog opened
   with no opener focused (a deep link) closes to its button: on Accounts, the record's name
   in the list.
3. **When the opener is gone, focus goes to the page's `h1`** (`main h1`, given
   `tabindex="-1"` if it has none, without scrolling). A layout-effect cleanup checks, before
   React detaches the DOM, whether the opener or its dialog held focus, or the dialog was still
   open with focus on the body (a form disables its focused Save button while it writes; first
   E2E run caught this). Only then, and only if focus is on the body (or a detached node) a
   tick later, does it move. A row that unmounts while the person is
   elsewhere never steals focus.
4. **The native trap is the trap.** Past the last control, Chrome hands focus to its own UI
   and the next Tab wraps back into the dialog; focus never reaches the page behind. That is
   the spec's behaviour and lets keyboard users reach the address bar, so no JS trap is added.
   Tests assert "never on the page behind, and wraps back", not "always inside".
5. **Inline panels stay as they are.** "Check their code", "Confirm it's you" and "Remove a
   way back in" use `role="dialog"` but are non-modal panels in the page flow (no trap is
   expected). Their focus on close is a follow-up, as they sit in household and security code.

## Consequences

- New modal dialogs should use `useModal`, not a fresh effect.
- `e2e/dialog-focus.spec.ts` covers the trap, Escape and return for Add anything and the
  Transactions sheet, the first-account fallback to the heading, and the `#edit=` deep link.
  `use-modal.browser.test.tsx` covers the hook alone.
- The heading fallback is a page-level target, not the nearest sibling row: simple and
  predictable, at the cost of a few more Tabs back to where the person was.
