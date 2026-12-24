# ADR-0073 — Goal status, goal detail and the current SIP

**Status:** Accepted · 2026-12-05 · issue #195 · builds on [ADR-0071](0071-m5-dashboard-and-goal-maths.md) §3–§4, completes [ADR-0072](0072-home-dashboard.md) §6

## Context

ADR-0071 settled the goal maths (`projectGoal`) and the optional `monthlyContribution`.
#195 draws them: status, meter and SIPs on each card (UX.md §3.6), and a goal detail
screen (§3.7). Three questions were left open. Which lens does status follow? Where does
detail live? And how do Home's nudges stay consistent with the cards?

## Decision

1. **A goal's status is its own, not a lens's.** The meter, status, shortfall, required SIP
   and projection use Household earmarks plus the goal's `monthlyContribution`. A member's
   share of a joint FD doesn't make a household goal look "off track". The card's amount line
   (`₹X of ₹inflated (2040)`) still follows the lens (ADR-0055), as since #192.
2. **Cards measure against the inflated target**, not today's rupees. The form keeps asking
   for the target in today's money, and detail shows both.
3. **Goal schema v2.** `monthlyContribution` (paise, ≥ 0, optional) and `GOAL_SCHEMA_VERSION = 2`
   with an identity upgrade from v1. A v1 build keeps v2 records as "too new" and never
   overwrites them (ADR-0051). The form labels it "Investing now ₹/month (optional)", and an
   unset value reads as 0 ("no SIP set").
4. **One goal book.** `useGoalBook()` (`src/features/goals/goal-status.tsx`) derives readable
   goals, lens and Household earmarks, projections and per-goal funding once. The list,
   detail and Home's nudges (`useOverview`) all read it, so a nudge and a card can't disagree.
   This replaces ADR-0072 §6's zero SIP.
5. **Detail route** `/goals/[id]` (since #365 `/goals/view?id=`, ADR-0131 §3). The id is the record id, and the goal is decrypted on the
   device. An unknown id says the goal isn't here (deleted, or not synced yet).
   Desktop puts funding in a side column.
6. **Funding taps open Accounts filtered to the holding's bucket** (`?bucket=`, ADR-0072 §4).
   There's no account detail route yet. A liability's claim shows with a minus sign.
7. **Errors are Alerts.** `targetPassed` replaces the meter and numbers with "The target date
   has passed … Edit the goal". Suitability warnings (ADR-0071) are Alerts naming the account.
   Tests assert that no NaN or Infinity is rendered.

## Consequences

- Goals written by this build are v2. Devices on an older build show them as unreadable
  until they update, and can't damage them.
- "Manage allocations" from detail waits for the allocation editor (#196).
- No new request or server surface. Nothing leaves the device.
