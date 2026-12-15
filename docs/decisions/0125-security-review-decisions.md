# ADR-0125 — Security review before v1.0: what we enforce and what we accept

**Status:** Accepted · **Date:** 2026-12-15 · **Issue:** #293

## Context

The whole app was compared with SECURITY.md ([report](../security-review-2026-12.md)). Most of the
model holds. Some controls were listed but never built, and the M8 brief left one question to the
review: do the household, record, vault and price routes need a rate limit?

## Decision

1. **Mail needs TLS.** `smtpOptions` sets `requireTLS` unless the mail server is on this machine.
   On port 587 nodemailer otherwise sends the password and the sign-in code in clear text when the
   server, or someone in between, offers no STARTTLS.
2. **CI does what SECURITY.md says, with fewer tools.** gitleaks; `pnpm audit` on what we ship, now
   from *moderate* up; GitHub's dependency review on each PR, dev packages included; CodeQL for the
   code and the workflows. These are free because the repository is public (ADR-0010).
   Not added: `osv-scanner` (largely the same advisories as `pnpm audit`), semgrep (CodeQL covers
   it) and an SBOM (nobody receives one; the lockfile lists every version).
3. **GitHub Actions are pinned to a commit**, with the tag in a comment. A tag can be moved to
   malicious code; a commit can't.
4. **E2E also runs for `src/sync`, `src/db`, `src/features/household` and `src/features/onboarding`.**
   The isolation and plaintext scans live there, and a sync-only PR used to skip them.
5. **No rate limit on data routes.** Only signed-in, invited members on the tailnet reach them,
   and sign-in itself is limited. A limit would mostly hit honest first syncs. What a member could
   really do is exhaust memory with a huge body, which #338 fixes at the source. **Revisit before
   the server is ever reachable from the internet.**
6. **Accepted for v1.0, with issues:** no remote sign-out (#339), and no member removal or key
   rotation (#340). Both need design first. Until then, keep app lock on for
   a device that could be lost, and invite only people you would trust with everything.

## Consequences

- A LAN mail relay without TLS stops working; use one with TLS or run it on the same machine.
- A moderate advisory in a shipped package now blocks every PR until it is fixed or overridden.
- Pinned actions don't update themselves: look at them when the dependencies are updated.
- CodeQL and dependency review run on PRs, but the `main` ruleset requires only `verify` and
  `security`. Dependency review is part of `security`; CodeQL isn't required.
