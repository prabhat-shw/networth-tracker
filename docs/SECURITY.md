# Security model & threat model

The security model **is** the product. See ADR-0001 (zero-knowledge), ADR-0002 (keys),
ADR-0005 (feed privacy).

## Assets we protect

Household balance sheet (accounts, balances, holdings), identifiers (PAN, folio, account
numbers), statements/attachments, and the *metadata* of all of it (how many accounts, of
what type, with which institutions).

The **succession packet** ([ADR-0097](decisions/0097-succession-packet.md), #32) adds one more:
each member's "if something happens to me" note (where things are, whom to call, what to do).
It is an ordinary `succession` record under the HDK, readable by every member by design, and a
map, never a key: no passwords, PINs, OTPs or recovery words.

| Threat to the packet | Mitigation |
| --- | --- |
| Host reads it | Sealed and padded like any record; no new server field. Its size can hint that a long record exists (accepted below) |
| Printed copy stolen or found | Print only after a confirm that says the page is unencrypted; no balances, folios or net worth on it, accounts list opt-in; advice to store it with the will and shred old copies; generic page title |
| Print to a cloud destination | The confirm says to pick a printer or Save as PDF; `window.print()` itself sends nothing |
| Shoulder surfing | Others' packets collapsed until tapped; print view rendered only on demand |
| A household member reads it | Intended: everyone holding the HDK, including members invited later. The editor says so |
| Another member edits or deletes it | Edits by a non-author read as an error entry (`memberId === modifiedBy`); deletes are the ADR-0054 gap, accepted |
| Secrets typed into it | Fixed copy plus on-device `secretHints` (PIN/OTP/password + value, Luhn card numbers, BIP-39 runs), non-blocking |
| Coercion | The packet only says where things are; without secrets in it, it unlocks nothing by itself |
| A removed member keeps old prints or the HDK | Not revocable: no member removal or HDK rotation yet (ADR-0002). Prints carry their date and "Replaces any earlier print" |

## Adversaries considered

| Adversary | Capability | Mitigation |
| --- | --- | --- |
| Host / cloud operator | Full DB + disk read | Records are AES-256-GCM ciphertext padded to 256-byte buckets ([ADR-0045](decisions/0045-sync-versioning-cursor-limits.md)); keys never leave devices |
| Network attacker | MITM, traffic analysis | TLS everywhere; Tailscale-only in production; whole-universe price downloads hide holdings |
| Stolen unlocked laptop | Live session | Auto-lock, keys wiped from memory on lock, passphrase/passkey to unlock |
| Stolen locked device | Disk read | IndexedDB holds ciphertext only; unlock key derived per session, never persisted. Built in #97 ([ADR-0041](decisions/0041-silent-first-run.md)). With app lock off ([ADR-0037](decisions/0037-onboarding-v2-key-on-device.md), [ADR-0038](decisions/0038-vault-v3-device-slot.md)), a non-extractable device key + the wrapped private key are kept in IndexedDB, so disk access yields the key (user's choice, banner [ADR-0042](decisions/0042-protection-banner.md); turning app lock off re-asks for the passphrase or a passkey, turning it on deletes the device key, [ADR-0043](decisions/0043-app-lock-and-slot-removal.md)); with app lock on, unchanged (E2E: no slot in IndexedDB, #92) |
| Malicious dependency | Exfiltration at runtime | Strict CSP on pages, workers and API replies, no third-party origins ([ADR-0122](decisions/0122-csp-and-security-headers.md)), lockfile + `osv-scanner` + dependency review, no analytics/CDN |
| Malicious statement file | Parser exploit | PDF/CSV parsed in a Web Worker with no network access; pdf.js sandboxed; fuzz-style parser tests; XLSX unzip capped (entries, bytes per entry and in total) and XML without DTDs ([ADR-0083](decisions/0083-xlsx-reader.md)); the import screen parses XLSX in a one-shot module worker with a 30 s timeout, file kept in page state only ([ADR-0092](decisions/0092-import-review-screen.md)); CSV read strictly (RFC-4180, UTF-8 only, 20 MiB / 100k rows / 200 columns, errors never echo content) and headers matched exactly against presets ([ADR-0101](decisions/0101-csv-reader-header-presets.md)); PDF text read by pdf.js in that worker's own thread (no worker script, cMap, font, wasm or any other request; no rendering), capped at 20 MiB and 300 pages, errors shape-only and the password never kept or echoed ([ADR-0099](decisions/0099-pdf-reader.md)); the import screen routes by extension then `detectStatement`, refuses an unknown PDF, and holds a PDF password only in the field until it is sent to that worker ([ADR-0107](decisions/0107-import-screen-pdf-csv.md)); a saved column mapping holds only a header hash, a layout id, column numbers and a date format in `localStorage`, read back through Zod ([ADR-0108](decisions/0108-column-mapping-step.md)) |
| Malicious server swaps an invitee's public key | Relays a key it controls | Static-static ECDH wrap + out-of-band key fingerprint check before inviting ([ADR-0019](decisions/0019-household-key-wrapping.md)) |
| Stranger reaching a fresh server | Signs up before the owner | One-time, atomic first-owner claim only while no user exists ([ADR-0046](decisions/0046-first-sign-up-owns-empty-server.md)); production is Tailscale-only; sign in right after the first deploy |
| Curious household member | Legitimate login | Per-record ownership; private (non-shared) records are wrapped only to their owner |
| Us (the developers) | Bugs | Plaintext-scan test on the DB, cross-household E2E isolation test, no PII in logs |

## Controls (enforced in CI)

- gitleaks (secrets), CodeQL/semgrep (SAST), `osv-scanner` + dependency review, SBOM
- Doc-size caps, typecheck, Biome, unit tests
- `src/crypto` known-answer vectors (RFC/Wycheproof/PHC) and fail-closed tests on every PR
  ([ADR-0013](decisions/0013-crypto-primitives-and-envelope.md)); production Argon2id params
  asserted there, while other tests use the bounds floor for speed ([ADR-0028](decisions/0028-fast-kdf-in-tests.md))
- Identity vault tests: the private key is absent from the stored vault, and create /
  change / restore make no `fetch` or IndexedDB call ([ADR-0018](decisions/0018-identity-vault-and-recovery-code.md))
- Device slot ([ADR-0038](decisions/0038-vault-v3-device-slot.md)): the device key is non-extractable before
  and after an IndexedDB round trip; the store holds only key, public key and wrap; another
  identity, an extractable key or tampering fails closed. Missing vault slots fail closed.
- App lock and slot removal ([ADR-0043](decisions/0043-app-lock-and-slot-removal.md)): a slot rebuilt from the passphrase or a passkey
  opens the same key, a wrong one fails closed; app lock on leaves IndexedDB empty; removing
  the last recovery method throws, and the server refuses such a vault upload (PGlite, #108).
- Recovery before first data ([ADR-0040](decisions/0040-recovery-method-before-first-data.md)): the server refuses an invite (409) while the caller's
  vault has no recovery slot (PGlite test); each chooser option's saved vault really opens
  with that option, and Face ID drops the device slot only after the upload (browser tests).
- Passkey slots ([ADR-0033](decisions/0033-vault-passkey-slots.md)): a wrong PRF output, salt or credential, or a wrap moved to
  another credential or vault, fails closed; the PRF output is never in the vault or a request.
  Fast unlock (#75, [ADR-0034](decisions/0034-passkey-fast-unlock-ux.md)): the post-unlock enrol
  window closes on lock, use, dismissal and after 2 min, and never opens after a passkey unlock
- M1 E2E (`e2e/m1-acceptance.spec.ts`, [ADR-0036](decisions/0036-e2e-record-probe.md)): B decrypts A's
  record (pushed for real once A has a recovery method), restore on a fresh profile, cross-household 404, and no passphrase, recovery phrase or
  record plaintext in any request, browser storage or server table; the E2E-only record probe is
  asserted absent from a normal build
- Onboarding v2 E2E (#92, `e2e/onboarding-v2.spec.ts`): link sign-in lands in the app; with app
  lock off IndexedDB holds exactly one slot (a non-extractable AES-GCM key + public key + wrapped
  bytes), with it on, and on every new device, none; a fresh profile opens with the passphrase
- Record sync: the server applies a push only over the stored version, refuses it (409) without a recovery
  slot, and checks only envelope shape and 256-byte padding (PGlite, [ADR-0045](decisions/0045-sync-versioning-cursor-limits.md)). The record codec
  fails closed on a wrong household key, a swapped id or version, a replayed older envelope, a flipped
  `deleted` flag, a kid mismatch or any tampered byte ([ADR-0047](decisions/0047-record-plaintext-format.md))
- Local record store ([ADR-0048](decisions/0048-local-record-store.md)): IndexedDB rows hold only sealed fields and routing (browser
  test dumps every row and finds no plaintext); versions and the cursor never move backwards;
  the in-memory plaintext cache empties on lock and auto-lock and refuses writes while locked;
  the E2E leak scan searches the record store too
- Local price store ([ADR-0067](decisions/0067-client-price-cache.md)): IndexedDB `nwt-prices` holds only the public
  universe files the server serves to everyone; the refresher never reads a record, so every device asks for all
  seven kinds in the same order; the E2E leak scan allows this database and searches it too
- Sync engine ([ADR-0049](decisions/0049-sync-engine.md)): an envelope that fails to decrypt is skipped and never stored or
  shown; a locked session stops every run (`LockedError`); conflict retries are bounded
- M2 E2E (`e2e/m2-acceptance.spec.ts`, [ADR-0050](decisions/0050-sync-wire-up.md)): an offline write reaches the other member
  after reconnecting; a stale-base conflict resolves LWW on both; a delete propagates; every
  stored envelope is padded to 256-byte blocks; no record text or recovery phrase in any
  request, browser storage (incl. the record store) or table. The sync handle holds no key and
  its plaintext snapshot empties on lock (unit)
- M3 E2E (`e2e/m3-acceptance.spec.ts`, #140): two named members add a joint FD (50/50) and a solo
  PPF through Add anything; both devices show the hand-computed Me/Household/member figures;
  every envelope is padded; no member name, record name, amount (`"value":…`), share or kind
  in any request, browser storage (incl. the record store) or table; another household gets 404
- M4 E2E (`e2e/m4-acceptance.spec.ts`, #172): two households with different holdings (MF, US
  stock via FX, NSE, crypto) send the same price requests (one fixed `latest` URL per kind, no
  query or body; compared minus cookie and referer); values match hand-computed figures at
  half-paisa edges; three-day-old files show the stale warning; a poisoned file is rejected by
  `ingest()` and the last good one keeps serving; no instrument code, units, name or kind in any
  request, browser storage or table; the other household gets 404
- M5 E2E (`e2e/m5-acceptance.spec.ts`, #201): Playwright's clock walks a two-member household
  through three check-ins, so the snapshots are ones the app wrote; the timeline draws each one,
  the lens holds across screens, a goal's status/progress/shortfall/SIP and the portfolio XIRR
  match hand-computed figures, A's allocation edit and auto-tag rule reach B by sync, one
  snapshot per day survives; price requests are fixed URLs only; no account, goal or
  transaction text, record type (`snapshot`, `goal`, `transaction`) or rule in any request,
  browser storage or table
- In-app links that carry user text (Insights → Accounts `#q=<name>`, `#edit=<id>`) put it in
  the URL fragment, which the browser never sends, not a query string that a dynamic route
  would hand to the server and its logs; browser tests assert the hrefs ([ADR-0089](decisions/0089-insights-card-actions-and-index.md))
- Vault wire codec rejects out-of-bounds KDF params and malformed vaults; the server stores
  only re-encoded vaults and refuses a public-key change ([ADR-0022](decisions/0022-identity-vault-relay.md))
- Member relay: a wrap goes only to an invitee of that household who has a vault, under
  that vault's public key. The invitee decrypts the creator's record in a PGlite test
  ([ADR-0023](decisions/0023-household-member-relay.md))
- Key session: lock (5-min auto-lock, `pagehide`) leaves no key reachable; an unlock that
  finishes after a lock is discarded ([ADR-0024](decisions/0024-lock-unlock-session.md))
- First run (browser tests): nothing is sent before the recovery kit is confirmed; no
  request, storage or IndexedDB holds the passphrase or recovery words
  ([ADR-0027](decisions/0027-first-run-implementation.md))
- Restore with the kit (browser tests): only the re-wrapped vault is sent; the words and
  new passphrase appear in no request or storage; the old passphrase stops working
- Household gate (browser tests): a wrap from someone else is used only after the member
  confirms that sender's code; **No** installs nothing ([ADR-0030](decisions/0030-household-key-after-unlock.md))
- Household panel (browser tests): the inviter wraps the HDK only after *It matches*, to the
  exact key whose code was shown; *It doesn't match* cancels the invite and wraps nothing ([ADR-0031](decisions/0031-inviter-household-panel.md))
- CSP E2E (`e2e/csp.spec.ts`, [ADR-0122](decisions/0122-csp-and-security-headers.md)): fetch, beacon, image, script and frame
  to a third party are blocked, a worker can send nothing at all, and `expectNoLeaks` fails on any
  violation the app causes itself
- E2E security specs: *household B cannot read household A*, *DB contains no plaintext*
- Succession packet ([ADR-0097](decisions/0097-succession-packet.md)): the printed accounts list picks name, kind, institution, owners
  and nominee only (unit test: no value, note, last4 or folio); printing calls no `fetch`, XHR or
  beacon and a cancelled confirm prints nothing (browser tests); E2E scans for the packet's text,
  contacts and the word `succession` in API requests, browser storage and every table

- Snapshot ids ([ADR-0070](decisions/0070-daily-snapshots.md)): derived from the HDK without exporting it (AES-GCM keystream
  → HKDF → non-extractable HMAC key, sign only); tests assert two devices agree, ids differ per
  date and household, and the key can't be exported.

## Explicitly accepted risks

- Lose passphrase + recovery kit + spouse's copy ⇒ data unrecoverable (disclosed in-app).
- Third-party price feeds are unofficial and may break or be poisoned; every price has a
  manual override and a staleness indicator.
- Auth tables (ADR-0020) hold account data in the clear: email, display name, session IP
  and user agent, passkey public keys. Needed to decide who may sync; none of it is financial.
- Whoever controls a member's mailbox can sign in as them (email code or magic link,
  [ADR-0039](decisions/0039-magic-link-sign-in.md)). Sign-in gates ciphertext only; it never yields a data key. Links carry the
  token in the URL fragment (never in logs), work once, and need a tap on *Continue*.
- A malicious script in the page could still **navigate** it to another site with data in the
  address: no CSP directive prevents that ([ADR-0122](decisions/0122-csp-and-security-headers.md)).
- Traffic *volume* (roughly how many records exist) is visible to the host. Accepted.
- A succession packet's ciphertext size can tell the host that a household has an unusually
  long record. Its content and type stay sealed ([ADR-0097](decisions/0097-succession-packet.md)).
- A printed succession packet is plaintext on paper: the app warns, but can't recall or revoke it.

## Reporting

This is a private, single-household project. Security issues go in a GitHub issue labelled
`area:security` — the owner is the only reporter.
