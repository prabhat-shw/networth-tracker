# ADR-0128 — Signing out, here and on other devices

**Status:** Accepted · **Date:** 2026-12-15 · **Issue:** #339

## Context

There was no way to sign out, or to cut off a lost phone. A session lasts 7 days and renews while
it is used (security review, finding 1). With app lock off, the browser also keeps a key that
opens everything (ADR-0037).

## Decision

1. **Settings → Signed-in devices** lists the live sessions and signs one out. The next request of
   that device gets a `401`.
2. **Our own route, `/api/identity/sessions`**, not Better Auth's `/list-sessions`. That one gives
   the page every session token, and refuses a session older than a day. Ours names sessions by
   id and returns no token and no IP address.
3. **Signing out here deletes what this browser holds**, in this order: the session on the server,
   the device key, the household's records, the keys in memory. If the server can't be reached,
   nothing is deleted and the app says so. If the browser refuses to delete, the app says that too.
4. **Refused without a recovery method.** The device key is then the only way to the data, and
   deleting it would lose everything. The row says *Add a way back in first*.
5. **Changes that haven't synced** are named in the confirm step, because signing out loses them.
6. **A device signed out from elsewhere keeps its local copy.** Deleting on a `401` would also hit
   a session that merely expired, and could destroy someone's only key. A thief could stay offline
   anyway. The confirm step says what signing out can't do.

## Consequences

- A lost phone gets nothing new, but whoever opens it can still read what it had if app lock was
  off, and can sign in again through its mail or passkey. Lock or erase the phone too.
- Changing the household key is the real answer to a stolen key: #340.
- Device names come from the User-Agent: a hint, not proof. *Last seen* moves at most once a day,
  when the session renews.
- Price files and small preferences stay after signing out. They hold nothing about the household.
