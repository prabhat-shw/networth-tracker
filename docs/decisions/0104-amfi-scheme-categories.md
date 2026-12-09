# ADR-0104 — AMFI scheme categories decide a fund's tax class

**Status:** Accepted · 2026-12-09 · issue #267 · amends [ADR-0082](0082-post-tax-networth.md), extends [ADR-0064](0064-prices-and-valuation.md) §5 · brief `docs/phases/M6.md` item 13

## Context

ADR-0082 guesses a fund's tax class from its name. That misses equity savings and arbitrage
funds (equity), balanced hybrids (other) and conservative hybrids (debt). AMFI's `NAVAll.txt`
already groups schemes under category headings, such as `Open Ended Schemes(Debt Scheme -
Liquid Fund)`, and we download the whole file daily. Keeping the heading costs no new request,
so no holding leaks.

## Decision

- **Parser.** `parseAmfi` treats a one-field line matching `Open Ended|Close Ended|Interval
  Fund …(X)` as a heading. `X` (trimmed, ≤120 chars) applies to every scheme below it until the
  next heading. Fund-house lines don't reset it. Schemes before any heading get no category.
- **Universe shape.** Optional `categories: Record<category, code[]>` (category → codes).
  This inverts the `code → category` shape the issue sketched. Universe files without it still
  validate. `categoryOf(u, code)` builds the reverse map once per universe (WeakMap).
- **Size.** Measured on a synthetic 15k-scheme universe (base 1.81 MB raw, 237 kB gzip).
  `code → category` adds 618 kB raw (+34%) and 48 kB gzip. A list plus an index per code adds
  177 kB raw and 32 kB gzip. `category → codes` adds 136 kB raw and 35 kB gzip, with no
  cross-reference to validate. The server keeps 400 days of raw JSON and Dexie stores it raw,
  so the raw size counts. We use `category → codes`.
- **Mapping** (`taxClassOfCategory`, first match wins, case-insensitive):

  | Category contains | Class |
  |---|---|
  | `overseas`, `gold`, `silver` | other |
  | starts `Debt Scheme`; exactly `Income`; `Conservative Hybrid` | debt |
  | `Balanced Hybrid`, `Multi Asset` | other |
  | `Aggressive Hybrid`, `Arbitrage`, `Equity Savings`, `Balanced Advantage`, `Dynamic Asset` | equity |
  | `Sectoral`, `Thematic` | name decides |
  | starts `Equity Scheme`; exactly `ELSS` | equity |
  | anything else (Index Funds, Other ETFs, FoF Domestic, Solution Oriented, `Growth`) | name decides |

- **Use.** `TaxHolding.category` is optional. `taxClass(data, category)` uses the mapping
  first, then ADR-0082's name rules. `taxEstimateOf` looks up an `amfi`-sourced fund in the
  cached AMFI universe.

## Ambiguous cases (why)

- **Balanced advantage / dynamic asset allocation → equity.** Most of these funds hedge with
  arbitrage to keep gross equity at 65% or more, so they are taxed as equity. A few are not.
- **Multi asset → other.** Most hold under 65% equity and over 35%, which makes them neither
  equity nor a "specified fund".
- **Conservative hybrid → debt.** It holds at most 35% equity, which makes it a specified fund
  under s.50AA from April 2023.
- **Sectoral/thematic → name.** International thematic funds are listed here. The name check
  catches overseas, US and Nasdaq funds; everything else stays equity.
- **Index funds, other ETFs, domestic FoF → name.** These can be equity, debt (target
  maturity, gilt) or overseas. The name tells them apart better than the category.

## Consequences

- Hybrids the name check misread are now right. A fund outside the universe, or a renamed
  category, falls back to the name check. Categories only proxy a fund's real equity share.
