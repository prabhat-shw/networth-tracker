# ADR-0081 — Parallel issue tracks with background agents

**Status:** Accepted · 2026-12-06 · owner request · amends CLAUDE.md rule 7, keeps [ADR-0008](0008-branching-and-review.md)

## Context

About 35–45 issues remain to v1.0, and several are independent of each other: M5 Insights
(#28, #29), M6 import (#190), M7 nominee alerts (#31). Working them one per session in
sequence is slow. CLAUDE.md rule 7 said not to spawn subagents unless the owner asked; on
2026-12-06 the owner asked to run independent issues in parallel with background agents.

## Decision

1. **One agent = one issue = one worktree = one branch = one PR.** ADR-0008 holds unchanged.
   A track with several issues (#28 → #29) runs them one after another, each with a fresh
   agent, never two issues in one agent.
2. **Only independent issues run together.** Two tracks may not edit the same feature files
   (e.g. #28 and #29 both touch `insights.tsx`, so they share a track). Issues that depend on
   others (#34 → #201 → #183) wait.
3. **At most three tracks at once.** Every PR rewrites `docs/STATE.md` and appends to
   `SESSION_LOG.md`, `CHANGELOG.md` and the README block, so each extra track adds a merge
   conflict. Three is the owner-approved default.
4. **ADR numbers are reserved before agents start.** The lead assigns each agent its number,
   so two branches never both write the same ADR number.
5. **The lead session coordinates.** It writes each agent a self-contained brief (the agent
   starts cold), merges only on the owner's word once CI is green, then merges `main` into
   the next PR and resolves the shared-doc conflicts (keep both log lines, `pnpm docs:sync`).
6. **Agents never merge.** `area:crypto` and `area:security` work still waits for the owner's
   explicit approval. Crypto design (#112) is not run as a background agent: the owner
   reviews it in a session.
7. **Repo rules bind agents too:** Conventional Commits, no AI attribution, the definition of
   done, and stopping to propose a split past about 6 source files.

## Consequences

- Throughput goes up roughly with the number of tracks. The extra cost is one cold start per
  agent, plus resolving shared-doc conflicts at merge time.
- The owner can't steer an agent mid-task, so mistakes surface at PR review instead.
- Concurrent local browser-test runs can collide on the Vitest port. Agents retry; CI is the gate.
