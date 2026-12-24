# ADR-0132 — Unlocking without the server

**Status:** Accepted · **Date:** 2026-12-24 · **Issue:** #355

## Context

Since ADR-0131 the page loads offline, but the gate asks the server three things before it can
unlock: who is signed in (Better Auth's session), the identity vault, and this member's wrapped
household key (with the household list). Offline, each ends on a sign-in or error screen, so
the device's records can't be seen without the home server.

## Decision

1. **A device copy of those three answers**, in IndexedDB `nwt-kept` (`src/features/offline/`),
   one entry per kind and user: `{userId, email}`, the vault as sent by the server
   (`VaultWire`), the household list and the wrapped household key. Nothing new is stored in the
   clear: the vault and the wrap are already built to sit on an untrusted server, and the list
   holds only ids. The email is the one personal detail; the session cookie already implies it.
2. **Written on every good answer** (and on every vault upload the server accepts, and once per
   gate mount while the household key is loaded, so a device set up in one visit has it, #360),
   **read only when the server can't be reached:** a fetch that
   throws, or a 502, 503 or 504 (Tailscale Serve answers 502 when the app is down, ADR-0129).
   Any other answer, a 401 or 404 included, is the truth and the copy is not used.
3. **The copy opens nothing by itself.** Unlocking still needs the passphrase, a passkey, the
   recovery kit or this device's slot; the household key is unwrapped and its sender checked
   by `resolveHousehold` exactly as online, sender fingerprint included (ADR-0030). A stolen copy is the server's
   ciphertext plus an email.
4. **The server's "signed out" wins.** When the session check answers without a session (a 401,
   or none), the device copy is deleted, so a device signed out elsewhere (ADR-0128) can't
   reopen from it the next time it is offline.
5. **Signing out here deletes it** with the device slot and records (ADR-0128).
6. **Sync is unchanged** (ADR-0050): offline edits wait in the local store and go out when the
   server answers again. Better Auth asks for the session again when the browser comes online.

## Consequences

- With the server off, a device that was signed in opens, unlocks and shows its figures.
- A device signed out elsewhere while it stays offline keeps working until it next reaches the
  server, as an open tab already did. Its next online check deletes the copy.
- A device that has never been opened online since this change has no copy yet: one visit first.
- The E2E leak scan reads `nwt-kept` too.
