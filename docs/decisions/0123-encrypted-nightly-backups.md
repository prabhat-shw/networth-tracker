# ADR-0123 — Encrypted nightly backups, copied to another tailnet device

**Status:** Accepted · 2026-12-15 · owner decisions (destination, key custody) · issue #292 · builds on [ADR-0006](0006-deployment-topology.md)

## Context

The home server holds the only copy of the household's ciphertext, and of the vaults that
open it. ADR-0006 planned `pg_dump | age`. It didn't say where copies go, who holds the key,
what runs the job on an unknown host OS, or what happens when a step fails.

## Decision

- **Destination (owner, 2026-12-15): another device on the owner's tailnet, over SSH.** No cloud
  storage. Host, user, folder and key are configuration. We use SFTP, which every OpenSSH server
  has (Windows too), so the device needs no `rsync`. Host keys are checked against a pinned
  `known_hosts`; an unknown or changed key fails the copy.
- **Key custody (owner, 2026-12-15): only `age` public keys on the server.** The identity stays
  elsewhere and is piped or pasted in at restore; it is never an argument, variable or file there.
  `BACKUP_AGE_RECIPIENT` takes several keys, so a spouse's key can open backups too.
- **A compose service runs the schedule**, so Windows, macOS and Linux behave the same. The
  `backup` profile keeps it off until `.env` is set up. It runs at 02:30 IST, after the 23:30
  price ingest, and catches up on start if the machine was off.
- **A dump is the whole database**, price history included. That history can't be downloaded
  again, and the drill compares net worth, which needs the same prices.
- **Failure rules.** Plaintext only flows through pipes. The file gets its real name after
  `pg_dump`, `gzip` and `age` all succeed. A missing `records` table is an error. A failed copy
  exits 3, keeps the local file and prunes nothing here; the next run sends what was missed. The
  service is `unhealthy` when no run has fully succeeded for 26 hours. One attempt per night.
- **Retention: 7 daily, 4 weekly, 12 monthly**, about 20 files, applied separately on each side
  from the file names. Days cover a mistake noticed at once; months cover damage found late.
  Nothing local is pruned while the database has no records.
- **Restore is one transaction.** The file is first read to its end; `COMMIT` is sent only if the
  second read also succeeds. A database with any table is refused without `--replace`, which
  drops and reloads inside that same transaction.
- **Pinning:** the image is `postgres:17.12-alpine3.24` by digest. `age` 1.3 and OpenSSH come from
  Alpine's signed packages for that release. The major version must move together with `db`.

## Consequences

- CI (`backup.yml`) runs the real compose file and migrations: dump, wipe, restore, compare every
  row, plus the failure cases. The drill on the home server stays a manual owner step.
- **A restore can be older than the devices.** They keep a higher pull cursor and newer versions
  ([ADR-0045](0045-sync-versioning-cursor-limits.md)), so they can miss later changes. DEPLOYMENT.md H6 resets each
  device's local copy. Edits since the backup are lost unless typed again; a better path needs app work.
- A vault in a backup opens with the passphrase of *that night*. Changing the passphrase does
  not protect older backups.
- The server can write to, and delete from, the folder on the other device, so someone who takes
  over the server can destroy both copies. Offline copies are the owner's choice.
- Losing the identity makes every backup useless, though not the live data.

## Alternatives rejected

- **Host cron or Task Scheduler:** a different setup per OS, outside the repo.
- **`pg_restore --clean`:** leaves tables that the dump doesn't know about.
- **`rsync`:** needs installing on the other device. **Cloud storage:** owner decision.
- **Keeping the identity on the server to test each backup:** a stolen server would open them all.
