# Security model & threat model

The security model **is** the product. See ADR-0001 (zero-knowledge), ADR-0002 (keys),
ADR-0005 (feed privacy). Last compared with the code on 2026-12-15:
[security review](security-review-2026-12.md).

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
| Malicious dependency | Exfiltration at runtime | Strict CSP on pages, workers and API replies, no third-party origins ([ADR-0122](decisions/0122-csp-and-security-headers.md)), lockfile, `pnpm audit` + dependency review, CI actions pinned to commits ([ADR-0125](decisions/0125-security-review-decisions.md)), no analytics/CDN |
| Malicious statement file | Parser exploit | PDF/CSV parsed in a Web Worker with no network access; pdf.js sandboxed; fuzz-style parser tests; XLSX unzip capped (entries, bytes per entry and in total) and XML without DTDs ([ADR-0083](decisions/0083-xlsx-reader.md)); the import screen parses XLSX in a one-shot module worker with a 30 s timeout, file kept in page state only ([ADR-0092](decisions/0092-import-review-screen.md)); CSV read strictly (RFC-4180, UTF-8 only, 20 MiB / 100k rows / 200 columns, errors never echo content) and headers matched exactly against presets ([ADR-0101](decisions/0101-csv-reader-header-presets.md)); PDF text read by pdf.js in that worker's own thread (no worker script, cMap, font, wasm or any other request; no rendering), capped at 20 MiB and 300 pages, errors shape-only and the password never kept or echoed ([ADR-0099](decisions/0099-pdf-reader.md)); the import screen routes by extension then `detectStatement`, refuses an unknown PDF, and holds a PDF password only in the field until it is sent to that worker ([ADR-0107](decisions/0107-import-screen-pdf-csv.md)); a saved column mapping holds only a header hash, a layout id, column numbers and a date format in `localStorage`, read back through Zod ([ADR-0108](decisions/0108-column-mapping-step.md)) |
| Malicious server swaps an invitee's public key | Relays a key it controls | Static-static ECDH wrap + out-of-band key fingerprint check before inviting ([ADR-0019](decisions/0019-household-key-wrapping.md)) |
| Stranger reaching a fresh server | Signs up before the owner | One-time, atomic first-owner claim only while no user exists ([ADR-0046](decisions/0046-first-sign-up-owns-empty-server.md)); production is Tailscale-only; sign in right after the first deploy |
| Curious household member | Legitimate login | None by design: every member holds the household key and can read and change every record. There are no private records. Ownership shares decide the figures, not who can see them. Removing a member isn't possible yet (#340) |
| Thief of a backup file | Has the file, or the device or disk it sits on | `age`-encrypted to a key that is never on the server ([ADR-0123](decisions/0123-encrypted-nightly-backups.md)). Without that key only file sizes and dates show. With it, see *What a backup holds* |
| Us (the developers) | Bugs | Plaintext-scan test on the DB, cross-household E2E isolation test; errors logged without messages or query parameters ([ADR-0126](decisions/0126-safe-error-logs-and-body-caps.md)) |

## What a backup holds

A backup is a full `pg_dump`, encrypted with `age` ([ADR-0123](decisions/0123-encrypted-nightly-backups.md)). Inside that layer it's the same
as the live database: household data is still ciphertext, and the metadata is readable. Someone
with a backup **and** the age private key sees:

| Table | Readable content |
| --- | --- |
| `user` | Email, display name, whether the email is verified, dates |
| `session` | Session tokens, IP address, user agent, dates. Includes sessions still live that night. The cookie must also be signed with `BETTER_AUTH_SECRET`, which isn't in the dump, so a token alone doesn't sign anyone in |
| `passkey` | Passkey name, public key, credential id, use counter, device type, whether it is synced |
| `account`, `verification` | Which sign-in provider; the email and a hash of each pending code or link. The OAuth token and password columns exist, but email sign-in leaves them empty |
| `rate_limit` | Client IP addresses with the path they called |
| `households`, `household_members`, `household_invites`, `invites`, `server_owner` | Who shares a household with whom, member public keys, wrapped household keys, dates, and unsalted SHA-256 hashes of invited addresses and the first owner's (a guessed address can be confirmed) |
| `identity_vaults` | Public key, KDF settings, which unlock methods exist, and the private key wrapped under each |
| `records` | Ids, household, version, `seq`, last update, deleted flag and padded size. So: how many records, and when they change. No type, name or amount |
| `price_universes` | Public prices, the same for everyone |

| Threat | Mitigation and what is left |
| --- | --- |
| Stolen backup, no age key | Nothing readable. A quantum computer could break X25519 one day; what it would open is the row below |
| Stolen backup **and** age key | The metadata above leaks. Records stay sealed, but the passphrase can be guessed offline against the vault, slowed by Argon2id, so a weak one is the real risk. The recovery code is too long to guess. Changing the passphrase doesn't protect older backups: make a new age key and delete the old files on both sides |
| Age key lost | No backup can be opened; live data is unaffected. Make a new key, set `BACKUP_AGE_RECIPIENT`, take a backup at once. Keep the key in two places, or add a second recipient. The drill (DEPLOYMENT.md H7) proves the key still works |
| Server taken over | It holds no key that opens backups, but its SSH key can delete or replace the other device's copies. The key is limited to file transfer. Keep an occasional offline copy if this matters to you |
| Forged backup | `age` public keys don't prove who wrote a file. A planted one could hold any SQL, and a restore runs it as the database superuser. Restore only files you trust; records inside still fail closed on the client unless sealed under the household key |
| Impostor of the receiving device | SSH host key pinned in `known_hosts`; a mismatch fails the copy. It would only receive an encrypted file |

## Controls (enforced in CI)

- gitleaks (secrets), CodeQL (static analysis of the code and the workflows), `pnpm audit` on shipped
  packages and dependency review on every PR, both from *moderate* up ([ADR-0125](decisions/0125-security-review-decisions.md))
- Sign-out ([ADR-0128](decisions/0128-sign-out-and-signed-in-devices.md)): a device signed out from another gets `401` on its next request; signing out here
  leaves no device key and no records in IndexedDB (E2E, `e2e/sign-out.spec.ts`); the device list never
  carries a session token (PGlite)
- Home stack (`stack.yml`, [ADR-0127](decisions/0127-least-privilege-on-the-server.md)): the app container is read-only, without capabilities, and its
  database login can't create, alter or drop a table; Caddy cuts off bodies over 5 MB
- A sign-in request is answered before the address is looked up or mail is sent (unit, ADR-0127)
- Server logs: a failing query on a data or sign-in route logs no email, token or other parameter, and every
  API route goes through that wrapper; a request body is cut off at its cap while reading (unit, [ADR-0126](decisions/0126-safe-error-logs-and-body-caps.md))
- Mail is sent only over TLS, unless the mail server is on the same machine (unit, ADR-0125)
- Doc-size caps, typecheck, Biome, unit tests
- Backup round trip (`backup.yml`, [ADR-0123](decisions/0123-encrypted-nightly-backups.md)): dump, wipe, restore, every row identical; a wrong
  key, a cut file, SQL that fails half way and a database in use all change nothing; a failed dump
  leaves no file and prunes nothing; an emptied database prunes nothing on either side; an unknown SSH host key fails the copy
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
  kinds in the same order; the E2E leak scan allows this database and searches it too
- Service worker ([ADR-0131](decisions/0131-service-worker.md)): caches only this origin's pages, `/_next/static/` and
  public files, every screen saved at install with the hashed files its HTML names; never `/api/`, another origin, a
  non-GET or a live router answer, which goes to the network with a 3 s limit (`cacheRule`, unit-tested and copied
  into the worker). Each screen's whole-tree router data is saved at install in its own cache, the same app shell in
  Next's wire form, used offline so a screen change keeps the key in memory ([ADR-0133](decisions/0133-offline-screen-changes.md)).
  Its own CSP allows `connect-src 'self'` and nothing else. Sign-out deletes every cache; the E2E checks the
  cache holds no `/api/` answer and no email, router copies included
- Device copy ([ADR-0132](decisions/0132-unlock-offline.md)): IndexedDB `nwt-kept` holds the server's last answers
  (signed-in id and email, vault wire form, household ids, wrapped HDK), read only when a fetch throws, gets no
  answer within 4 s, or a proxy answers 502/503/504; it opens nothing without an unlock, and the HDK's sender is checked as online. Deleted at
  sign-out and whenever the server answers with no session; the E2E leak scan reads it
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
- Server restored from a backup ([ADR-0124](decisions/0124-sync-after-restore.md)): devices put newer records back; the sealed
  timestamp decides, so a server that only claims a restore can't roll a record back (unit)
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

- **Whoever controls the server controls the app it serves.** A host that sends changed JavaScript
  could capture the passphrase or the keys at the next unlock. The encryption protects against
  reading the server's disk, database and backups, not against this. It is why production runs on
  your own machine, reachable only over your tailnet (ADR-0006).
- **No member removal or household key rotation yet** (#340). Someone once added keeps access.
- **Signing a device out can't reach into it** ([ADR-0128](decisions/0128-sign-out-and-signed-in-devices.md)). It gets nothing new, but keeps what it
  downloaded, readable there if app lock was off. Whoever can open its mail or passkey can sign in again.
- **No rate limit on household, record, vault and price routes** ([ADR-0125](decisions/0125-security-review-decisions.md)): only signed-in members on
  the tailnet reach them. Revisit before exposing the server to the internet.
- Lose passphrase + recovery kit + spouse's copy ⇒ data unrecoverable (disclosed in-app).
- Third-party price feeds are unofficial and may break or be poisoned; every price has a
  manual override and a staleness indicator.
- Auth tables (ADR-0020) hold account data in the clear: email, display name, session IP
  and user agent, passkey public keys. Needed to decide who may sync; none of it is financial.
  Backups carry the same data, inside the `age` layer (*What a backup holds*).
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

The repository is public (ADR-0010). Use GitHub's **Report a vulnerability** on the Security tab if it
is shown; otherwise open an issue labelled `area:security` without details that would help an
attacker, and ask for a private channel. The owner files findings as ordinary issues.
