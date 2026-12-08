# ADR-0097 — Succession packet: a sealed "if something happens to me" note

**Status:** Accepted · 2026-12-09 (owner approved as proposed) · issue #32 · builds on [ADR-0002](0002-key-hierarchy-and-sharing.md), [ADR-0016](0016-features-borrowed-from-other-apps.md), [ADR-0054](0054-typed-records-and-member-profiles.md)

## Context

Issue #32 (ADR-0016 idea 6): each member leaves the household a note (where things are, whom to
call, what to do) that others can read without the author, plus a printable copy. No new server
field; nothing leaves the device in the clear.

## Decision

1. **Record.** New envelope type `succession`, schema v1, one per author, random id (ADR-0054: an id
   from the user id would leak the type). `{ memberId, whereThings?: text(3000), whatToDo?:
   text(3000), contacts: ≤12 × { name: text(80), role?: text(80), phone?: text(32), note?: text(200)
   }, reviewedOn: isoDate, printedOn?: isoDate }`, at least one section filled. Like a profile, it
   counts only if `memberId === modifiedBy` (else an error entry), so nobody edits another's packet.
   Older builds keep it as an unknown type, never written (ADR-0051). A test seals the biggest
   packet, in 4-byte characters, under `MAX_ENVELOPE_BYTES` (64 KiB).
2. **Who reads it.** Records are sealed under the HDK, so **every member holding the HDK reads every
   packet**: today's members and anyone invited later (an invite wraps the same HDK). The server
   keeps only the latest version, so a later member sees the current text, not old edits. Members
   can't be removed yet and there is no HDK rotation (ADR-0002): a future removed member keeps the
   old HDK, any synced copy and any print. The editor says: *"Everyone in this household can read
   this, including anyone you invite later."* A one-member household gains only the print.
3. **Deletes.** ADR-0054's gap applies: any member can tombstone another's packet. Accepted for one
   household; the author sees *"You haven't written one"* again.
4. **Where it lives.** Route `/settings/succession`, *"If something happens to me"*, linked from
   Settings → Security and the Household panel. Yours is a form (three prompted sections +
   contacts); others' are read-only, collapsed until tapped (shoulder-surfing). Chips: *"Reviewed 14
   months ago"* after 12 months, *"Edited since last print"* if `reviewedOn > printedOn`. No nudge.
5. **No secrets: a map, not a key.** Fixed copy above the form: *"Write where things are kept, never
   passwords, PINs, OTPs or your recovery words."* A pure `secretHints(text)`
   (`src/domain/succession/`) flags, never blocking the save: password/PIN/OTP/CVV/MPIN followed by
   a value, a Luhn-valid 13–19 digit number, six or more BIP-39 words in a row. The hint sits under
   its field: *"This looks like a PIN. Say where it's kept instead."* The packet may say where the
   recovery kit is kept (spouse recovery, ADR-0002; #112), never its words.
6. **Printable export, on-device.** **Print** opens an inline confirm (`useInlinePanel`, ADR-0093):
   *"A printed copy isn't encrypted. Anyone who finds it can read it. Keep it with your will or in a
   locker, and shred old copies. Pick a printer or Save as PDF, not a cloud destination."* Confirm
   calls `window.print()` on a print-only view (Tailwind `print:`, as the recovery kit's Print).
   Not the hand-written kit PDF (ADR-0025): ASCII-only, it would garble ₹ and Indian scripts. Page:
   *If something happens to {name}*, dates printed/reviewed, sections, contacts, footer *"Not
   encrypted. Replaces any earlier print."* Opt-in *"Add my accounts (no balances)"* lists each
   asset/liability the author owns: name, kind, institution, owners, nominee yes/no; never values,
   folio, registration, address or net worth. Title *"Household note"*; printing sets `printedOn`.
7. **Sync and offline.** An ordinary record: offline edits push later; one author's concurrent edits
   resolve LWW (ADR-0049). Drafts live in component state only (never `localStorage` or
   `sessionStorage`) and go with the plaintext cache on lock.
8. **Size leak.** All fields are sealed, but a long packet's size can hint that one exists. Accepted.

9. **Out of scope.** A dead-man's switch, timed release, or access for a non-member (lawyer,
   executor): each needs a server-held key or a trusted party, breaking zero-knowledge. Also out:
   email/share export, attachments, a member-private note, Shamir splits, member removal/rotation.

## Consequences

Build: #246 (record + hints), #247 (editor + nav), #248 (print + E2E), all `area:security`. The E2E leak
scan adds the packet's text, contacts and the word `succession`.
