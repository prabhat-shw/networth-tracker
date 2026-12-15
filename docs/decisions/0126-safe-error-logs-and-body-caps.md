# ADR-0126 — Error logs without account data, and body caps that hold

**Status:** Accepted · **Date:** 2026-12-15 · **Issue:** #338

## Context

The security review ([report](../security-review-2026-12.md), findings 2 and 3) found that a failed
query reached the server log with its parameters, so an email, session token or IP could be
printed. Three things print errors whole: Next.js, Better Auth's logger, and the router inside
Better Auth, which ignores that logger. Request bodies were also buffered before their cap applied.

## Decision

1. **Error messages are never logged.** Drizzle puts parameters in them, and Postgres and SMTP
   quote values back. `describeError` (`src/server/safe-log.ts`) keeps the error type, its code,
   the query text with `$1` placeholders, and the stack's code locations.
   Our own setup mistakes are the exception: `ConfigError` messages are fixed sentences.
2. **Every API route is wrapped in `safeRoute`**, which logs that description and answers a plain
   500, so Next.js never sees the error. A test lists the routes and fails on an unwrapped one.
   `health` and `version` are exempt: one swallows errors, the other has no data.
3. **Better Auth** logs through `authLog`, and `onAPIError.throw` hands unexpected errors to
   `safeRoute`. Expected ones (a wrong code, a rate limit) are answered as before.
4. **Bodies are counted as they arrive** (`readText`), and reading stops at the cap.
   Caddy adds a 5 MB cap on every request, which also covers the Better Auth routes.

Rejected: filtering known patterns out of the log text. It misses whatever nobody thought of.

## Consequences

- Logs say less. A mail failure shows `EAUTH` or `EENVELOPE`, not the server's sentence.
- The price-ingest lines still log messages: they handle public data only.
- If `MAX_PUSH_BODY_BYTES` (4 MiB) grows, raise Caddy's cap too.
- Staging has no Caddy; Vercel applies its own body limit.
- New routes: export `safeRoute(...)`. New setup errors: throw `ConfigError`.
