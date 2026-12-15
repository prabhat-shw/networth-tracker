# ADR-0127 — Least privilege on the home server, and sign-in mail in the background

**Status:** Accepted · **Date:** 2026-12-15 · **Issue:** #341

## Context

The security review ([report](../security-review-2026-12.md), findings 5 to 7) left three small gaps.
The app container had more rights than it uses and connected to Postgres as the superuser. An
emptied database could push real backups off the other device. The answer to a sign-in request
took longer when the address had an account, because only then was a mail sent.

## Decision

1. **Container:** the app runs read-only (with `/tmp` and Next's cache in memory), without Linux
   capabilities and with `no-new-privileges`. It already ran as a normal user.
2. **Database:** the app signs in as `networth_app`, which can read and write rows in `public` and
   nothing else. `scripts/db-app-role.mjs` creates it after every migration, in the `migrate`
   service, which keeps the owner login. Default privileges cover tables added later, and running
   it on every start repairs a restored database, because dumps carry no grants.
   It has its own password, `APP_DB_PASSWORD`. Compose refuses to start without it: falling back to
   the owner's password would hand code running in the app the superuser again.
3. **Backups:** with no records in the database, nothing is pruned on either side.
4. **Sign-in mail** is looked up and sent after the answer (Next's `after`), so every address gets
   the same answer in the same time. A failure is one `mail-failed` log line.
5. **`scripts/stack-test.sh`** starts the real Compose stack in CI and checks all of this, plus
   Caddy's body limit (ADR-0126). Until now nothing ran that stack before a deploy.

Staging is unchanged by 1 to 3: Vercel has no container of ours, and Neon holds synthetic data.

## Consequences

- **Upgrading needs one new line in `.env`** (DEPLOYMENT.md H4).
- Someone whose mail can't be sent sees "check your mail" and nothing arrives; the log says why.
  Before, a failed link showed an error.
- A statement that changes tables must be a migration. The app can't do it at run time.
- Postgres and Caddy keep their images' default rights.
