# Security review before v1.0 (2026-12-15)

Issue #293. The app as built at `40f1943` (after #337) compared with [SECURITY.md](SECURITY.md).
Decisions are in [ADR-0125](decisions/0125-security-review-decisions.md).

**Result:** no high finding. The core promise holds: the server gets ciphertext and metadata, keys
stay on the device, and price requests are the same for everyone. Two medium findings are fixed
here; the other three, and the open low ones, have issues.

**How:** reading the code (every API route, all of `src/crypto`, the lock session, the parsers'
limits, price fetching, deployment files, CI and repository settings), and three experiments: the
built server with its database down, the mailer against a server without TLS, and `pnpm audit`.
**Not covered:** a real home server or phone, the inside of third-party packages, CAS parsing logic
beyond its limits, and an outside reviewer. One AI-assisted session did this; it isn't a
penetration test.

## Findings

Medium: a realistic mistake or attacker gets something they shouldn't. Low: needs unusual access,
or has little effect.

| # | Rank | Finding | Outcome |
| --- | --- | --- | --- |
| 1 | Medium | No sign-out and no way to end another device's session. With app lock off, a lost unlocked phone keeps reading the household's data | **Fixed** in #339, with limits (ADR-0128) |
| 2 | Medium | A failing database query is logged with its parameters. Seen: IP and path. Sign-in queries can print an email, session token or code hash. Never household plaintext | **Fixed** in #338 |
| 3 | Low | Request bodies are buffered before the size limit applies when `Content-Length` is missing, and always on the vault route. A signed-in member could exhaust memory | **Fixed** in #338 |
| 4 | Medium | A member can't be removed and the household key can't be changed. Mentioned only in the succession-packet table | #340; accepted for v1.0 |
| 5 | Low | With an emptied database, pruning still runs on the other device and could replace real backups over time | **Fixed** in #341 |
| 6 | Low | The app container keeps default Linux capabilities and a writable filesystem, and uses the Postgres superuser | **Fixed** in #341 |
| 7 | Low | Sign-in response time shows whether an address has an account (tailnet only) | **Fixed** in #341 |
| 8 | Medium | On port 587 mail fell back to clear text if the server offered no TLS: SMTP password and sign-in code readable on the way. Reproduced | **Fixed**: TLS required |
| 9 | Medium | CI lacked controls SECURITY.md listed: static analysis, dependency review, `osv-scanner`, SBOM | **Fixed**: CodeQL and dependency review added, the claim corrected |
| 10 | Low | GitHub Actions used movable tags | **Fixed**: pinned to commits |
| 11 | Low | E2E, with the isolation and plaintext scans, didn't run for PRs touching only sync or the local store | **Fixed**: paths added |
| 12 | Low | Secret scanning, push protection, Dependabot alerts and private vulnerability reporting are off on GitHub | Owner's setting, below |

## Where SECURITY.md was wrong

- "Private records are wrapped only to their owner": there are no private records. Every member
  can read everything in the household.
- Serving changed JavaScript was not listed. Whoever controls the server can send an app that
  steals the passphrase. This is true of every web app with end-to-end encryption, and the reason
  production is your own machine. It is now an accepted risk.
- Reporting assumed a private repository.

## What was checked and holds

- **Plaintext:** the record routes check only envelope shape, size and padding. Record reads take a
  cursor and household id in the URL, nothing else. The app's own log lines hold price-feed
  results only. `/api/health` hides driver errors.
- **Access:** every `/api/households/:id` route calls `guardHousehold` first and answers 404 to
  outsiders. The one exception, declining an invite, acts only on the caller's own invite and
  always answers 204. The cron secret is compared in constant time.
- **Keys:** Argon2id at 64 MiB and 3 passes, with bounds on what a server can send back; a fresh
  96-bit IV per record; id and version authenticated; private keys not extractable in a session;
  a household key wrapped by someone else is used only after the codes are compared.
- **Lock:** keys are dropped on lock, on leaving the page and after 5 minutes, and an unlock that
  finishes after a lock is discarded.
- **Sign-in:** codes and links are stored hashed, expire and are rate limited. Links carry the
  token in the fragment. Accounts need an invite, except the first on an empty server.
- **Files:** each reader caps size and expansion while reading, DTDs are refused, and the worker
  has a 30 s limit and can't use the network (CSP).
- **Prices:** URLs are fixed, or built from a date or the committed ticker list.
- **Supply chain:** frozen lockfile in CI, read-only default token, no repository secrets, no known
  vulnerability in shipped packages, no environment file or key committed.
- **Deployment:** Postgres isn't published; Caddy binds to the configured address (since #349: `127.0.0.1` only, behind Tailscale Serve); `.env` is kept
  out of the image.

## For the owner

GitHub → **Settings → Advanced Security**: turn on Dependabot alerts, secret scanning with push
protection, and private vulnerability reporting. All are free for a public repository.
