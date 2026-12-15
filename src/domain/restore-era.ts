/**
 * Sequence eras (ADR-0124). A restore moves `households.record_seq` to the minute it ran times
 * `ERA` (`scripts/backup/restore.sh`), above any `seq` handed out before it. So the pull cursor
 * of every device stays valid, and the number itself says when the server was last restored.
 * Writes then count up inside the era as usual. A server that was never restored is in era 0.
 */
export const ERA = 10_000_000;

/** The `seq` the latest restore started from, or 0. A device whose cursor is below it must compare. */
export const restoredSeq = (recordSeq: number): number =>
  Math.floor(recordSeq / ERA) * ERA;
