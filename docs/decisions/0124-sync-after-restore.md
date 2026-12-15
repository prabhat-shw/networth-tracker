# ADR-0124 — Sync after the server is restored from an older backup

**Status:** Accepted · 2026-12-15 · issue #335 · amends [ADR-0045](0045-sync-versioning-cursor-limits.md) (push base, `seq`), builds on [ADR-0123](0123-encrypted-nightly-backups.md)

## Context

After a restore, devices can be ahead of the server. Three things broke, all silently:

- The server handed out old `seq` numbers again, so a device whose cursor was already past them
  never pulled those changes.
- Records changed after the backup stayed on one device and were never offered back.
- The next edit of such a record got stuck: the server answered `400` for a record it no longer
  had, or returned an older copy that the device refused as a replay.

## Decision

- **A restore starts a new sequence era.** `restore.sh` sets every `households.record_seq` to the
  current minute × 10,000,000, in the same transaction as the dump. Every later `seq` is above
  any handed out before, so no cursor can skip a change. Restoring the same file twice gives two
  eras. No new column or migration: the era is read from the number (`src/domain/restore-era.ts`).
- **Pull also returns `restoredSeq`**, where the latest era began (0 if never). A device whose
  cursor is below it compares every record once (`src/sync/reconcile.ts`), then moves past it.
- **The later edit wins**, by the `modifiedAt` sealed inside the record, as in any conflict. A
  record or delete that the server lost is pushed again, unchanged.
- **Versions still only go up.** Push takes an optional `base`, the stored version it replaces
  (default `version − 1`), so a device can put version 7 back over version 4. If the server's
  copy wins but has a version this device would call a replay, it is sealed again above it.
- **The user is told** once per session, on the device that put records back.

## How this differs from a malicious rollback

The server could claim a restore at any time and serve old envelopes. It gains nothing: the old
copy carries an older sealed timestamp, so the device keeps its own and pushes it again. Only a
household member can seal a later one. Normal pulls keep the replay floor (ADR-0047). What is
left is clock skew: if an older version was written by a device whose clock ran ahead, the
server could make that version win. A new device has no copy to compare with, as before.

## Consequences

- Edits made after the backup survive if any device that has them syncs again. A device that
  never returns takes its unique edits with it.
- Only records heal. A household, member, invite or vault change made after the backup is still
  lost (DEPLOYMENT.md H6).
- A comparison decrypts every record once per device and restore: hundreds of small records.
- A server restored by other means than `restore.sh` keeps the old problem.
- `seq` now has up to 15 digits: still exact in JavaScript and within `?since=`, until the year
  2160. An era has room for 10 million writes.
- A member could push a very high `version` and block later edits. Members can already delete any
  record, so this adds no new power.

## Alternatives rejected

- **A restore id column:** clearer, but a migration, and older dumps wouldn't have it.
- **Detecting `seq` going backwards on the device:** fails once others have pushed past its cursor.
- **Clearing each device by hand** (H6 until now): loses every edit made since the backup.
- **Server versions win after a restore:** turns the server's word into a rollback.
