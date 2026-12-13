# Glossary

Finance and engineering terms in one place. Fuller explanations:
[money concepts](02-money-concepts.md) and [how the app works](04-how-the-app-works.md).

## Money

| Term | Meaning |
| --- | --- |
| **AMFI** | Industry body publishing every Indian mutual fund's NAV daily — the app's free price source |
| **Asset / Liability** | What you own / what you owe |
| **Basis point (bps)** | One hundredth of a percent. The app stores every share and percentage as whole basis points (50% = 5 000, 100% = 10 000) so no float touches money ([ADR-0051](../decisions/0051-record-types-and-common-fields.md)) |
| **CAGR** | Smoothed annual growth rate of a lump sum |
| **CAS** | Consolidated Account Statement — one PDF listing holdings across fund houses and demat accounts |
| **CAMS / KFin** | Registrars that administer mutual fund folios |
| **Demat** | The electronic account that holds your shares |
| **Earmarking** | Tagging money to a goal; untagged money shows as *Unallocated* |
| **EPF / VPF** | Employees' / Voluntary Provident Fund — salary-linked retirement savings |
| **ESPP** | Employee Share Purchase Plan — buying employer shares at a discount |
| **Estimated value** | A value the app grows on its own between your updates, from your last typed value and its date: interest for deposits, PPF, EPF and small savings at their declared or stated rate; interest and repayments for money lent; monthly instalments for a chit before its prize (after it, the chit is ₹0 and the instalments still to pay are a liability, [ADR-0121](../decisions/0121-won-chit-liability.md)); a chosen depreciation curve for a vehicle. A new typed value always restarts it ([ADR-0113](../decisions/0113-m7-estimated-values.md), [ADR-0115](../decisions/0115-accrual-rules.md), [ADR-0117](../decisions/0117-money-lent-and-chit-schedules.md), [ADR-0118](../decisions/0118-vehicle-depreciation.md)) |
| **Dated rate table** | The government and EPFO rates per quarter or year, kept as data in the code and updated by PR; past its last declared period the last rate is assumed and the caption says so ([ADR-0114](../decisions/0114-dated-rate-table.md)) |
| **FD / RD** | Fixed / Recurring Deposit |
| **FI** | Financial Independence — investments could cover expenses indefinitely |
| **Folio** | Your account number with a fund house |
| **Inflated target** | What a goal will cost by its target date, after inflation |
| **Linked transfer** | Money moved between two of the household's own accounts (savings into an FD). Stored as two legs sharing a `transferId`, so it never counts as money added or withdrawn ([ADR-0062](../decisions/0062-linked-transfers.md)) |
| **Liquidity** | How fast an asset becomes spendable money |
| **NAV** | Net Asset Value — price of one mutual fund unit, published daily |
| **Nudge** | A short card on Home pointing at something to act on: money not earmarked to a goal, a goal behind or past its date, stale prices. At most three, most important first ([ADR-0072](../decisions/0072-home-dashboard.md)) |
| **Ownership lens** | Whose view the figures take: *Household* counts everything in full; *Me* or a named member counts only that person's share of each record (half of a 50/50 joint FD). Toggled on Home ([ADR-0055](../decisions/0055-networth-lenses-and-rounding.md), [ADR-0059](../decisions/0059-home-hero-and-sync-status.md)) |
| **NPS** | National Pension System — market-linked retirement account; valued from the daily NAV file of every scheme when an entry names its scheme ([ADR-0116](../decisions/0116-nps-nav-universe.md)) |
| **NSDL / CDSL** | The two depositories holding Indian shares electronically |
| **NSE / BSE** | India's two main stock exchanges |
| **Member profile** | A member's display name (and chart colour), kept in an encrypted record each member writes for themselves; the server knows members only by id. An owner with no profile reads "Former member" ([ADR-0054](../decisions/0054-typed-records-and-member-profiles.md)) |
| **Ownership share** | The percentage of an item belonging to a person |
| **Paise** | 1/100 of a rupee. All money is stored as whole paise |
| **PPF** | Public Provident Fund — 15-year tax-free government savings scheme |
| **Required SIP** | Monthly investment needed to close a goal's gap. Each goal card shows it beside the SIP the household says it invests now; status (on track, at risk, off track) compares where that SIP lands with the inflated target ([ADR-0073](../decisions/0073-goal-status-and-detail.md)) |
| **RSU** | Restricted Stock Unit — employer shares that vest over time; with its grant entered, vested units follow the calendar and only they count; "Record N vested" turns each vest into a tax lot at the cost you type ([ADR-0119](../decisions/0119-rsu-vest-lots.md)) |
| **Tax lot** | One purchase of a holding: units, what they cost and when. A sell uses up the oldest lots first (FIFO), which decides the gain and whether it is short- or long-term ([ADR-0063](../decisions/0063-tax-lots.md)) |
| **Post-tax net worth** | What the household would keep if it sold every priced holding today, after an *estimated* capital-gains tax worked out from its tax lots and a rule table per financial year. Not tax advice ([ADR-0082](../decisions/0082-post-tax-networth.md)) |
| **Grandfathering (2018)** | Equity and equity funds bought by 31 Jan 2018 count their gain only from that day's market value, so each such lot can store it |
| **SGB** | Sovereign Gold Bond — government bond priced to gold |
| **SIP** | Systematic Investment Plan — fixed monthly investing |
| **SSY** | Sukanya Samriddhi Yojana — savings scheme for a girl child |
| **XIRR** | Return rate accounting for irregular cash flows; the honest measure for SIPs |

## Engineering

| Term | Meaning |
| --- | --- |
| **ADR** | Architecture Decision Record — a short note capturing a decision and its reasoning |
| **AES-256-GCM** | The encryption used for every record; also detects tampering |
| **Argon2id** | Deliberately slow function turning a passphrase into a key, to resist guessing |
| **Biome** | The linter and formatter; `pnpm check` runs it |
| **Ciphertext** | Encrypted bytes. All the server ever stores |
| **Contract test** | A test run against the API itself, so an implementation can be swapped safely |
| **Dexie** | Friendly wrapper over IndexedDB |
| **Drizzle** | Typed TypeScript layer for talking to Postgres |
| **E2EE** | End-to-end encryption — only the endpoints can read the data |
| **ECDH** | Key agreement, used to wrap the household key for another member |
| **HDK** | Household Data Key — the shared key that unlocks the household's records |
| **IndexedDB** | The browser's built-in database; how the app works offline |
| **Last-write-wins (LWW)** | When two devices edit the same item, the later edit (by the time stored inside the encrypted item) is kept |
| **Next.js** | The framework hosting the app shell and the small API |
| **Passkey** | Fingerprint/face login replacing a password, tied to the device |
| **Device slot** | The private key wrapped under a non-extractable key kept only in this browser, so the app opens with no passphrase. Never uploaded. See ADR-0038 |
| **Fast unlock (PRF)** | Unlocking with a passkey: its PRF output (a per-passkey secret only that device can produce) opens a vault slot. See ADR-0033/0034 |
| **Playwright** | Runs the app in a real browser for end-to-end tests |
| **Postgres** | The server's database, storing ciphertext only |
| **PWA** | Progressive Web App — a website installable to a home screen, works offline |
| **Ruleset / branch protection** | GitHub rules stopping direct pushes to `main` |
| **Security code** | A short fingerprint of a member's public key, read aloud to check nobody swapped keys when joining |
| **SHA** | The short commit id stamped into each build, so you know which build you are running |
| **Succession packet** | A member's "if something happens to me" note (where things are, what to do, whom to call), an ordinary encrypted record every household member can read but only its author can edit; printable on-device, never holds passwords ([ADR-0097](../decisions/0097-succession-packet.md)) |
| **Sync cursor (`seq`)** | A per-household counter the server stamps on every saved change; a device asks for "everything after N" |
| **Tailscale** | Private network making the home server reachable without exposing it publicly |
| **Tombstone** | A "this was deleted" marker, so deletions propagate between devices |
| **Vitest** | The unit test runner; its suite is the pull-request gate |
| **WebCrypto** | The browser's built-in cryptography, used instead of shipping our own |
| **Zero-knowledge** | The server holds your data but cannot read it |
