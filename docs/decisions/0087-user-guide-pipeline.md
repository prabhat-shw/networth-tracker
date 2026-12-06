# ADR-0087 — User guide: generated screenshots on a synthetic household, PDF on demand

**Status:** Accepted · 2026-12-06 · issue #230 (part 1 of #183) · builds on [ADR-0035](0035-e2e-harness.md), [ADR-0036](0036-e2e-record-probe.md)

## Context

#183 asks for an end-user guide with screenshots and a PDF, pulled forward from M8 to M5. Its
approach named "`DEMO_MODE` data", but `DEMO_MODE` only marks staging (mail redirect, deploy
guard); it seeds nothing. The guide must never show a real household, screenshots must be
regenerated rather than hand-taken (kb/07), and the PDF must not add a dependency.

## Decision

1. **Screenshots come from the E2E stack only.** `pnpm guide:shots` runs
   `guide/shots.spec.ts` under its own `playwright.guide.config.ts` (same webServer and env as
   `pnpm e2e`, separate so `pnpm e2e` never writes files). It invites fresh accounts and types a
   made-up household through the real UI. It throws unless the base URL is `E2E_ORIGIN` and the
   database host is loopback, so there is no path to a real household or to staging.
2. **Phone first.** Each shot is 390 px wide (full page); a desktop 1280 × 800 shot is added
   where the layout differs. The E2E build's record probe (ADR-0036) is hidden by injected CSS;
   it never ships in a real build. Shots wait for sync to settle so they don't capture "Syncing…".
3. **The guide is Markdown in `docs/guide/`** (`README.md` first, then files by name), images in
   `docs/guide/img/`, committed so the Markdown reads on GitHub.
4. **PDF via Chromium's `page.pdf()`** (`pnpm guide:pdf`, `scripts/guide-pdf.mjs`). A small
   Markdown subset converter (headings, paragraphs, lists, quotes, images, links, emphasis,
   code) instead of a parser dependency; images inlined as data URIs and every network request
   aborted, so the PDF is built from the repo alone.
5. **The PDF is not committed** (`/user-guide.pdf` is ignored): it is a build output that goes
   stale with every screen change. It is attached to a GitHub release; README links the
   Markdown guide.

## Consequences

- A screen change makes the guide stale: kb/07's table gains a guide row, and the fix is to
  rerun `pnpm guide:shots` and edit the section.
- The converter rejects what it doesn't support (a heading glued to text, remote images), so
  the guide stays inside the subset rather than rendering wrongly.
- Part 2 (#231) writes the remaining sections and extends the shots script; no new tooling.
