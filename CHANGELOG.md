# Changelog

All notable changes are recorded here. Format follows [Keep a Changelog]; the project uses
semantic versioning (see ADR-0009). Entries are written from Conventional Commit subjects.

## [Unreleased]

### Fixed
- Mutual funds never got a NAV on the home server: AMFI refused the daily price download (#380).
  It is fetched again, so fund values update after the next price run.
- Offline, moving to another screen took about 6 seconds with nothing on screen, then asked to
  unlock again (#368). Screens now change without reloading, so the app stays unlocked; after the
  first change offline they open at once, and a thin bar shows while a tapped link loads.
- Pulling down on a screen reloaded the app, and with app lock on it asked to unlock again (#369).
  A pull-down no longer reloads; sync still runs by itself.
- Accounts, Goals and the other screens didn't open offline unless you had opened them online
  first, so nothing could be edited without a connection (#365). Every screen now opens offline.
  A goal's page has a new address; old links still work.
- Opening offline on a phone with Tailscale still connected took a long time, and "Syncing…" stayed
  up (#364). The app now waits a few seconds at most for the home server before using what the
  device kept.
- A phone set up in one sitting couldn't open its household offline (#360). It now keeps what it
  needs from the first sign-in.

### Added
- Passphrase fields, and the password field for a protected PDF, have a show/hide button (#375),
  so a long passphrase typed on a phone can be checked before unlocking. It hides again after you
  submit.
- NetWorth opens, unlocks and shows your figures without a connection, once you have opened it online
  (#353, #355, ADR-0131, ADR-0132). Changes made offline sync when the home server is back. See
  *Offline and sync* in the user guide.
- NetWorth can be installed on a phone or computer, with its own icon and window (#352, ADR-0130). See
  *Installing the app* in the user guide. On an iPhone, install it before you sign in.

### Security
- **Home server: HTTPS now comes from Tailscale Serve** (#349, ADR-0129, DEPLOYMENT.md H2). Before this,
  a home server couldn't be opened on its Tailscale name. Caddy now listens on `127.0.0.1` only, and
  sign-in limits count per device.
- Settings now lists your signed-in devices and can sign any of them out, for example a lost phone
  (#339, ADR-0128). Signing out of the device you're on also deletes the key and records it keeps.
- **Home server: add `APP_DB_PASSWORD` to `.env` before upgrading** (#341, ADR-0127, DEPLOYMENT.md H4).
  The app now runs with the fewest rights it needs and can no longer change database tables.
- An emptied database no longer removes older backups from the other device (#341).
- Asking for a sign-in code takes the same time whether or not the address has an account (#341).
- The server's log no longer contains email addresses, session tokens or IP addresses when a
  database query fails (#338, ADR-0126), and oversized requests are cut off while they arrive.
- Sign-in emails are now sent only over an encrypted connection (#293, ADR-0125). If your mail
  server doesn't offer one, no mail is sent. Gmail is unaffected.
- The whole app had a security review before v1.0 (#293). The findings and what is still open are in
  `docs/security-review-2026-12.md`.
- Restoring the server from an older backup no longer loses newer changes (#335, ADR-0124). Each
  device compares its records with the restored server, puts back what is newer, and says so.
- Patched the library that sends sign-in emails (#294): nodemailer 10.6.7 closes five moderate
  advisories about misread addresses and a slow reply from a hostile mail server.
- Encrypted nightly backups (#292, ADR-0123): the home server can dump its database every night,
  encrypt it to a key it never holds, and copy it to another device on your tailnet. Restoring
  is all or nothing. Off until you set it up (DEPLOYMENT.md H5 to H7).
- The app now tells the browser to block every connection to another site (#291, ADR-0122).
  Even a compromised library can't quietly send data out, and the worker that reads your
  statements can't use the network at all.
- Patched Next.js (#237): 16.4.5 closes seven moderate advisories, including cross-client
  response injection on self-hosted servers and cache and cookie disclosures.
- Patched sign-in library (#147): better-auth 1.7.12 closes a critical advisory where OAuth
  state could be replayed as a magic link, and a high-severity OAuth proxy sign-in flaw.
- Patched dependencies (#142): Next.js 16.4.2 closes two critical remote-code-execution
  advisories and a denial of service; zod and vite move past high-severity advisories.
- Encrypted sync is live (M2, #118): records written on one device now reach every other
  member's device, including edits made offline. When two people change the same record,
  both devices settle on the latest edit. The server still only ever sees padded ciphertext.
- Encrypted record push (M2, #114): devices can now upload sealed records. Each one applies
  only over the version it was based on, so an offline edit never silently overwrites a newer
  one. The server checks size and padding only, and still can't read a byte.
- The server refuses a sign-in-methods update that would leave no way back in (M1, #108),
  so a faulty app version can't strand your data on one device.
- Identity vault v3 (M1, #88): groundwork for "email and done" sign-in. The key can live on
  this device under a key no script can read, and a recovery method can be added later
  without re-entering anything; the server still sees only which methods exist.
- Dependencies (#86): Next.js 16.3.4 → 16.3.8 (critical `next/og` RCE advisory
  GHSA-vcvr-r3jv-pc5j); `sharp` ≥ 0.35.5 and `source-map-js` ≥ 1.2.2 via pnpm overrides.

### Changed
- The after-tax estimate is more accurate for mutual funds (#267, ADR-0104). A fund's tax
  class now comes from its AMFI category, which arrives with the daily price list, instead of
  being guessed from its name. Hybrid, arbitrage and equity savings funds are no longer misread.
- The first person on a new server just signs in with their email: no invite command on the
  host (#120). After that first sign-up, the server is invite-only as before.
- Home after sign-in (M1, #105): opens on an empty "Your household net worth will show up
  here" screen. Inviting someone is now an optional **Invite a member** action, not the
  first thing you see.
- First run asks nothing (M1, #97): after the email code or link, the app sets itself up
  on this device and opens; coming back on the same device opens it without unlocking. A
  way back in is chosen at the first invite. iPhone users get an "Add to Home Screen" hint.

### Added
- Won chits on Accounts and Goals (#323, ADR-0121): Accounts shows a won chit at ₹0 with
  "Won · ₹X of instalments left" and lists what is left to pay under Loans & Debts; Goals'
  Unallocated now subtracts it, matching Home.
- Won chits count as a debt (#315, ADR-0121): once a chit's prize month is reached it counts
  as ₹0, and the instalments still to pay reduce net worth, split by ownership, on Home and the
  timeline. The amount falls by one instalment a month until the chit ends.
- Yearly revalue reminder (#317, ADR-0120): a property, an investment-type insurance policy,
  a valuable, unlisted shares or a vehicle without a depreciation curve whose value is over a
  year old now shows a Home nudge naming the oldest one, with "Update it" opening its form.
  Saving a value clears it.
- Money lent and chit funds keep themselves current (#299, ADR-0117): money lent adds its
  interest (simple, or compounded yearly) and recorded repayments settle interest first; a
  chit adds one instalment a month until its prize month or its last month. Rows say
  "estimated from schedule"; typing a value still wins.
- Vehicle depreciation (#300, ADR-0118): a vehicle can follow a depreciation curve,
  declining balance or straight line, pre-filled at 15% a year for a new vehicle. Its value
  then falls from the figure you last typed, and the row says "estimated · depreciated from
  <date>". Choose "None" to keep typing the value yourself.
- RSU vests as tax lots (#312, ADR-0119): Accounts offers "Record N vested" on a grant whose
  vested units have no lots yet. Each vest date becomes one lot at the cost per unit you type
  from your employer's vest confirmation (the latest price is filled in).
- RSU and ESPP vesting (#298): an RSU entry can carry its whole grant (units, vesting months,
  cliff), and its vested units then follow the calendar, so net worth counts each vest on
  its day. Unvested units show on Accounts as "N unvested · not counted".
- NPS valued daily (#297, #309, ADR-0116): an NPS entry can name its scheme and units, and
  its value then follows the scheme's latest NAV from the NPS daily file, with an "as of" date.
  Every device downloads the whole file, so no request names your scheme.
- Estimated values (#306, #296, ADR-0113, ADR-0115): PPF, EPF, Sukanya Samriddhi, NSC, KVP,
  SCSS, fixed and recurring deposits now grow from your last typed value at their declared or
  stated rate, on Accounts, Home and the timeline, with an "estimated" caption. A new typed
  value always restarts the estimate.
- Suggested transfers (#268, ADR-0111): when money leaves a bank account and the same amount
  reaches another of your accounts within 3 days, the account's transactions offer to link
  them as a transfer, so it stops counting as money added and withdrawn. Nothing links until
  you press Link.
- User guide: importing statements (#270). A new section explains CAS, broker and bank
  imports, matching a file's columns, tax lots and re-importing, and how a statement and its
  password stay on your device.
- Import a bank statement (#265, ADR-0110): choose the bank account and a statement CSV adds
  its debits and credits as transactions. The closing balance becomes the account's value.
  Transactions already in the app are skipped, and no new account is created.
- Import broker exports (#264, ADR-0109): Zerodha and Groww holdings CSVs become shares and
  funds, and a Zerodha tradebook adds each trade as a transaction, with tax lots worked out
  first-in first-out. Importing the same file again adds nothing.
- Match a file's columns (#263, ADR-0108): when the import screen doesn't fully recognise a
  CSV or spreadsheet, it asks what the file is, which column holds each field and the date
  format, with a three-row preview. The choice is remembered on this device for files with
  the same columns, and can be forgotten from the import screen.
- Import a CAS statement (#262, ADR-0107): the import screen now takes a consolidated account
  statement PDF from CAMS, KFintech, NSDL or CDSL, asks for its password if it has one (a
  wrong one can be retried; it is never saved), and reviews its funds and shares like the
  spreadsheet. CSV files are recognised but not imported yet. Everything is read on your device.
- Record a sell (#266, ADR-0105): a fund, share or crypto holding's transactions now offer
  "Record a sell". Enter units, date and proceeds; the oldest units go first, the tax lots
  and value update, the proceeds are recorded as money out, and you see an estimate of the
  gain on each lot (short or long term). You can't sell more units than you hold.
- Print your "If something happens to me" note (#248, ADR-0097): after a warning that paper
  isn't encrypted, it prints a plain page with your sections and contacts, and, if you
  choose, a list of your accounts with no balances, folios or net worth. Nothing is sent
  anywhere; the note records when it was last printed.
- "If something happens to me" (#247, ADR-0097): Settings now has a place to write a note for
  your household (where things are, what to do, whom to call). Everyone in the household can
  read it; only you can edit yours. Text that looks like a PIN or password gets a gentle
  warning, and others' notes stay collapsed until you tap them.
- Groundwork for the "If something happens to me" note (#246, ADR-0097): a new encrypted
  record type that only its author can edit, and an on-device check that flags text that
  looks like a password, PIN, card number or recovery words. No screen yet.
- Import the interim net-worth spreadsheet (#223, closes #190): Accounts → "Import a
  spreadsheet" reads the `.xlsx` on this device (never uploaded) and shows every row before
  anything is saved: rows that can't be read with the reason, defaults it filled in, names
  that match no member or goal (you choose; an unknown goal can be created), and whether each
  row is new, an update or already up to date. Importing the same file again adds nothing.
- Insights card actions and index (#227): a row of chips at the top of Insights jumps to any
  card, and every card now leads somewhere: the timeline, a bucket or a search on Accounts,
  or straight into a stale record's form to update it. Names travel in the part of the link
  the browser never sends to the server.
- Institution suggestions (#34): the Institution field on the account form now offers the
  bank and broker names your household has already typed, most used first, so "HDFC Bank"
  stays one name. The suggestions come from your own records on this device, and the browser
  is told not to keep its own copy.
- Commission drag (#29): a "Regular vs direct" card on Insights shows what your regular-plan
  mutual funds have cost against the same scheme's direct plan, per fund and in total,
  worked out on this device from AMFI's public NAVs. It counts from when this app's NAV
  history starts, says so, and is labelled an estimate.
- Post-tax net worth (#28): a Pre-tax · Post-tax switch on Home and Insights shows what the
  household would keep if it sold its funds, shares and crypto today, after an estimated
  capital-gains tax worked out on this device from the tax lots you entered. Insights splits
  the tax by type and term. It's labelled an estimate, assumes the 30% slab, and says which
  holdings have no lots. Not tax advice.
- Nominee gap alerts (#31): Insights lists the assets with no nominee recorded, largest
  first, so the money your family would struggle to claim shows up top. Accounts rows show a
  "No nominee" chip. Dismiss any one you've handled elsewhere; dismissals stay on this device.
- Nifty 50 benchmark (#214, #215): Insights now shows what your portfolio's money would
  have earned in the Nifty 50, put in and taken out on the same dates as yours, beside your
  own return. It's the price index, which leaves out dividends, and the card says so. A year
  of index history fills in on the server over the week after an update.
- Insights snapshot cards (#200): four more cards on Insights. *What changed this month*
  lists each category's move, both directions. *Data hygiene* ranks values old enough to
  doubt by age times their share of assets, and says whether a late price feed or you should
  fix it. *Concentration* shows employer and single-stock exposure and ranks institutions.
  The *liquidity ladder* splits assets by how fast they become cash. A card that fails shows
  its own alert; the rest still render.
- Insights, this year (#199): a new Insights screen, linked from Home, answers why your
  number moved. It shows what you had about a year ago, what you added, what markets and
  interest did, and where you are today. It shows your money-weighted return (XIRR) for
  your portfolio and investments, with EPF, PPF, NPS and Sukanya Samriddhi listed apart
  because their rate is declared, not earned in a market. It also shows how much of the
  gain was real after 8% inflation. Until you have two months of daily history, each card
  tells you when it will be ready.
- Transactions on an account (#198): each account in Accounts has a Transactions link.
  Record money in or out with a date and a description, or a transfer to or from another
  of your accounts, which shows on both. Editing or deleting a transfer changes both sides
  together. The list is newest first. Recording a transaction doesn't change the account's
  value; it gives returns real dates to work from.
- Auto-tag rules (#197): give a goal a rule such as "all NPS and EPF" or "these fund codes",
  and new accounts that match arrive with the tag already filled in. You can see it on the
  form and remove it before saving. Goals' untagged view offers "Apply rules to N untagged
  accounts", which runs only after you confirm, and never changes an account that already
  has a tag.
- Goal allocation editor and bulk tagging (#196): every account shows a coloured strip of
  which goals it funds. Tap it to set each goal's share with a slider, or keep a fixed amount
  (say ₹5 L of an FD for Emergency) whatever the balance does, and watch the Unallocated chip
  update. The editor won't save more than 100% or more than the account is worth. Tap
  Unallocated on Goals to see every account with untagged money and tag it to a goal in
  one step. Goal detail edits each funding account's allocation directly.
- Goal status and detail (#195): each goal card shows ✓ On track / ⚠ At risk / ✕ Off track,
  a progress bar against the inflation-adjusted target, and the monthly SIP it needs beside
  the one you invest now (a new optional field on the goal). Tap Details for the shortfall,
  the accounts funding the goal, warnings when one doesn't suit it (an FD maturing after the
  target date), and a plain-language projection. A past target date shows a clear message
  instead of numbers.
- Home dashboard (#194): the hero now shows this month's change (▲/▼ with the amount), a
  12-month sparkline that opens the timeline, and an "Assets by type" bar whose parts open
  Accounts filtered to that bucket. Up to three nudges (unearmarked money, a goal behind or
  past its date, stale prices), most important first; a phone shows the top one and "N more".
  With fewer than two check-ins the trend says so instead of drawing a flat line.
- Net worth over time (#193): a new screen, opened from "See it over time" on Home, draws
  your net worth from each daily check-in plus today. Pick 1M, 3M, 1Y or All, compare up to
  two other people, see today's split by asset type or by member, or read it all as a table.
  It starts once you've had two check-ins.
- One lens everywhere (#192): Accounts and Goals now have the Me · Household · member
  switch too, and a choice made on one screen holds on the others. Under a member's lens,
  Accounts lists what they own at their share and Goals counts their share of each earmark.
  It goes back to Household when the app locks.
- Find a fund or share by name (#170): when adding a mutual fund, stock, US stock, crypto or
  RSU, type part of its name or code and pick it from a list. The list searches the prices
  already on your device, so nothing is sent anywhere. It shows today's price and fills in the
  value from your units. A code that isn't listed is still accepted with the value you enter.
- Live values (#169): mutual funds, shares, US stocks, crypto, vested RSUs, foreign bank
  balances and gold/silver with a weight are now valued from the day's public prices, on your
  device. Accounts shows "as of 31 Oct" per holding, a "⚠ price stale" warning once prices are
  over 36 hours old, and "manual value" when no price matched. Home and Goals show the price
  date behind the total.
- Prices on your device (#168): after you unlock, the app downloads the whole public price
  lists once a day, the same download for every household, and keeps them on the device, so
  values still work offline with the last prices it has.
- Daily prices (#167): the server now collects every public price list (mutual fund NAVs,
  NSE/BSE closes, US stocks, crypto, exchange rates, gold) each night at 23:30 IST, with a
  07:00 retry. A failed or broken feed leaves the previous day's prices in place.
- Tax lots on holdings (#26): mutual funds, stocks, US stocks, RSUs and crypto can record
  each purchase (units, cost, date, and the 31 Jan 2018 value for grandfathered lots). The
  lots must add up to the units held. Sells will use up the oldest lots first, as Indian tax rules require.
- Nominees on assets (#25): record who receives each asset, a household member or anyone
  else by name, with shares that must add up to 100%. Encrypted like every other field.
- Goals (#139): create, edit and delete goals (house, education, retirement and more) with a
  target, date, priority and owners. Each goal shows how much your accounts earmark to it,
  and an Unallocated card shows the rest of your net worth. Deleting a goal frees its money
  back to Unallocated.
- Home shows your net worth (#138): one figure for the household, for you, or for each
  member, switched with a toggle; joint records count by each owner's share. A sync line
  says when you last synced, when you're offline, and when your changes are waiting because
  you haven't added a recovery method yet.
- Accounts list (#137): every asset and liability, grouped by category with a total per
  section, ownership badges for joint and partner-owned records, how much is tagged to
  goals, and search. Tap a name to edit it. A record that can't be read shows as its own
  row and never hides the rest.
- Every kind can now be added, edited and deleted (#136): each type gets its own fields
  (maturity and rate for an FD, units and scheme code for a mutual fund, EMI for a loan),
  "Save & add another" keeps you in the same category, and you can tag a record to a goal.
- Add anything (#135): add an account, deposit, property, policy or loan from Home in three
  steps (category, type, details), with search. "Owned by" defaults to just you; split a
  joint record between members, and Save waits until the shares add up to 100%. A few types
  that need more details (mutual funds, RDs, money lent) arrive in the next update.
- Your name (M3, #132): Home asks what your household should call you. The name is stored
  encrypted, so only your household sees it, and you can change it at any time.
- Settings → Security (M1, #103): see your ways back in, add or remove them (one always
  stays), switch app lock on or off, and Lock now. Turning app lock off asks for your
  passkey or passphrase first. The protection banner's **Fix** opens it.
- Protection banner (M1, #101): a strip above the app names each risk to your data, such
  as no way back in, only one way back in, or app lock off, until you fix it. Passkeys
  that sync (iCloud Keychain, Google Password Manager) count as a second way back in.
- Protect before sharing (M1, #90): inviting someone needs a way back in first, either Face
  ID / passkey, a passphrase or a recovery kit; the server refuses otherwise. Choosing Face ID
  also turns on app lock.
- Magic-link sign-in (M1, #96): "Email me a link instead" beside the email code. The link
  works once, for 15 minutes, and signs in only when you tap Continue.
- Passkey fast unlock (M1, #74, #75): unlock with Face ID, a fingerprint or a passkey on
  browsers that support it; the passphrase opens in place as the fallback, and by itself after
  two failed tries. Set up at first run or from a one-time offer after a passphrase unlock.
- Household panel (M1, #64): invite a member by email, see pending and ready invites, and
  add a member only after comparing security codes; a mismatch cancels the invite.
- Joining a household (M1, #52, #63): the invitee waits with their code shown, then confirms
  the inviter's code before the household opens; cancel and decline an invite.
- Sign-in and first run (M1, #53-#55): email code sign-in (invite-only), passphrase, 24-word
  recovery kit (PDF/print), and a household created on first run.
- Lock and unlock (M1, #49, #54): passphrase unlock, auto-lock after inactivity, restore with
  the recovery kit from the unlock screen.
- Crypto core (M1): Argon2id, AES-256-GCM, ECDH P-256 key wraps, identity vault, household
  key with per-member wraps; server relays hold ciphertext and public keys only.
- Staging guard: Vercel builds fail unless `DEMO_MODE=true`; a demo banner shows on
  every page when it is on. `docs/DEPLOYMENT.md` covers home and staging.
- Database: Drizzle + Postgres, the ciphertext-only `records` sync table, `pnpm db:generate`
  / `db:migrate`, a one-shot Compose `migrate` service, and `/api/health` (ADR-0011).
- Build identity: `/api/version`, in-app build badge, and an update banner that offers a
  reload when the server is serving a newer build (ADR-0009).
- Branch-based workflow: ADR-0008, pre-push hook blocking direct pushes to `main`.
- Foundation: Next.js 16 + TypeScript strict + Tailwind v4 + Biome scaffold, integer-paise
  money module with Indian formatting, Docker Compose (app + Postgres + Caddy), CI
  (doc caps, typecheck, lint, tests, gitleaks, dependency audit).
- Docs: plan, architecture, threat model, session/context framework, ADRs 0001–0009.

### Fixed
- Accounts, Goals and the other screens didn't open offline unless you had opened them online
  first, so nothing could be edited without a connection (#365). Every screen now opens offline.
  A goal's page has a new address; old links still work.
- Statement import owner question (#288): "Who is …?" now lists you and every household
  member, even before anyone has saved a display name, so the rows can always be imported.
- Unlock screen copy (#238): the footer no longer promises that another household member can
  let you back in (member recovery isn't built yet, #112); it names a passkey or your recovery kit.
- Numbers typed with grouping commas (#239): units like `1,850.442` and amounts like
  `1,00,000` now save in the add/edit form, tax lots and the price preview, instead of
  leaving Save off. A comma in the wrong place (`18,50`) is refused rather than guessed at.
- Keyboard focus in confirm panels (#240): "Check their code", "Confirm it's you" and "Remove
  a way back in" now take focus when they appear (on the panel, or the passphrase field, never
  straight on the confirm button) and hand it back to the button that opened them on close.
- Keyboard focus in dialogs (#233): closing a form opened from an Insights link now puts focus
  on that account's name in the list, and when the button that opened a dialog is gone (your
  first account saved, a row deleted) focus moves to the page heading instead of being lost.
- Dark mode (#84): the page now follows the system theme, so inputs and buttons no longer
  turn black or invisible on a white page.
- Sign-in (#82): switching to the mail app for the code and coming back no longer empties the
  email field and hides the code field.
- Vercel builds: skip standalone output there (Next 16.3 `next-server.js.nft.json` ENOENT).
- Docker image builds from a Windows checkout: added `.dockerignore` and `public/`.

[Keep a Changelog]: https://keepachangelog.com/en/1.1.0/
