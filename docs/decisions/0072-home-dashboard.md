# ADR-0072 — Home dashboard: delta, composition and nudges

**Status:** Accepted · 2026-12-05 · issue #194 · builds on [ADR-0071](0071-m5-dashboard-and-goal-maths.md) §1–§3, [ADR-0070](0070-daily-snapshots.md)

## Context

UX.md §3.2 asks Home for a month delta, a 12-month sparkline, a composition bar that opens
Accounts filtered, and up to three ranked nudges, all on one phone screen (#34). The brief
leaves open what "this month" measures against, which lens the composition follows, how
Accounts receives the filter, and how goals rank before goals carry a current SIP.

## Decision

1. **Pure maths** in `src/domain/dashboard.ts`: `trend`, `composition`, `nudges`. The UI
   (`src/features/home/overview.tsx`, `nudges.tsx`) only draws them.
2. **Delta baseline.** The last real point on or before one month ago (`rangeStart("1M")`),
   against the latest point (today's live figure). If history is younger than a month, the
   oldest point is the baseline and the copy says "since 20 Nov", not "this month". With
   fewer than two points there is no delta and no sparkline, only "Your trend starts after
   two check-ins". Gaps are never filled (ADR-0071 §2).
3. **Composition follows the lens.** Snapshots hold Household buckets only, so the bar is
   computed live from valued assets at the lens's share (ADR-0055). Assets only; liabilities
   stay in the hero.
4. **Accounts filter is a URL**: `/accounts?bucket=<bucket>`. The page reads `searchParams`
   and passes a validated `Bucket` prop (an unknown value lists everything). The page is
   now dynamically rendered, which the client-rendered app shell doesn't mind, and the
   component stays testable without a router.
5. **Nudge ranking.** Unallocated (> 0 in the lens) first, then goals that are at risk, off
   track or past their date, by goal priority and then severity (past → off → at risk), then
   stale prices. Capped at three (`MAX_NUDGES`). Text and ⚠ carry the meaning, not colour.
6. **Goals project with `monthlyContribution: 0`** until the goal record carries one
   (ADR-0071 §4, #195). So the copy states the remedy ("₹X/mo gets it on track"), which is
   true either way. #195 passes the stored SIP once the field exists.
7. **Phone fit.** The phone shows the top nudge and an "N more" button; `lg:` shows all as a
   right rail beside a three-column hero · trend · composition row. Home's browser test
   loads the real stylesheet and checks the layout height at 390 × 844.

## Consequences

- The timeline's live point now includes the viewer before they set a name (as the snapshot
  writer already did), so "Me" no longer reads ₹0 today.
- No new request, record type or server surface; nothing leaves the device.
