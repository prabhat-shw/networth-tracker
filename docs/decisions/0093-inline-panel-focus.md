# ADR-0093 — Inline panels: focus in on open, back to the opener on close

**Status:** Accepted · 2026-12-08 · issue #240 · follows [ADR-0091](0091-dialog-focus-return.md) §5, UX.md §9

## Context

Three panels render inline in the page flow with `role="dialog"` and unmount to close:
"Check their code" (Household), "Confirm it's you" and "Remove a way back in" (Settings →
Security). They are not modal, so no trap is wanted. But nothing moved focus into them when
they appeared, and closing one dropped focus to the document body, so the next Tab restarted
at the top of the page. "Check their code" also swaps its pressed button for "Adding…" or the
stop warning, which loses focus mid-panel.

## Decision

1. **`useInlinePanel(step?)`** (`src/features/dialog/use-inline-panel.ts`) returns a ref for
   the panel. On mount it records the element that held focus (the opener) and moves focus in.
2. **Focus goes to the panel, not its first action.** The first action is a confirmation
   ("It matches — add …", "Yes, remove"); landing on it would let a stray Enter approve a
   code or remove a method. The panel gets `tabindex="-1"` and is focused, so a screen reader
   reads its label and the next Tab reaches the first action. A `[data-autofocus]` element wins
   when there is a safe one: the passphrase field in "Confirm it's you".
3. **Each new `step`** (the code check's `comparing` → `adding` → `stopped`) refocuses the
   panel, but only if focus has fallen out of it.
4. **On close**, as in ADR-0091: a layout-effect cleanup checks whether focus was in the panel
   or on the body; a tick later, if focus is still on the body or a detached node, it goes to
   the opener if it is connected and enabled, else to the page heading (`focusPageHeading`).
   Focus the person moved elsewhere is never taken back.
5. **`role="dialog"` stays.** ARIA allows a non-modal dialog (no `aria-modal`), and with focus
   moved in and returned these now behave as one. `region`/`group` would drop the "dialog"
   announcement that tells a screen-reader user a response is expected, and the E2E specs
   locate "Check their code" by role. No `aria-modal`, no trap.
6. "Remove a way back in" moved to `src/features/settings/remove-method.tsx` so the hook has
   a component of its own (and `security-settings.tsx` stays under 300 lines).

## Consequences

- New inline confirm panels should use `useInlinePanel`; modal ones keep `useModal`.
- "Confirm it's you" before *Add a way back in* closes into the recovery chooser: focus
  returns to the "Add a way back in" button just above it, and Tab carries on into the chooser.
  The chooser itself takes no focus yet.
- Covered by `use-inline-panel.browser.test.tsx` (panel focus, `data-autofocus`, step swap,
  heading fallback, focus moved elsewhere). The existing household and settings tests pass
  unchanged; no new E2E spec (ADR-0091's covers the modal path).
