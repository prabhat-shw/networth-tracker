# Prices, "as of", stale and manual values

## Where prices come from

Every day NetWorth downloads whole public price lists: every mutual fund NAV from AMFI, NSE and
BSE share prices, a list of US shares, NPS scheme NAVs, gold and silver rates, exchange rates
and the Nifty indices. Your device then looks up your own holdings in those lists. Because every household
downloads the same full lists, the server never learns what you hold.

## Picking a fund or share

For a mutual fund, share or coin, type part of its name or code. The matches come from the
price list already on your device; nothing is sent while you search. Pick one and enter the
units you hold, and NetWorth can fill in the value from the latest price.

An NPS account works the same way, one scheme per entry: search for the scheme (for example
"SBI scheme E tier I"), pick it and enter its units from your NPS statement. Leave the scheme
empty to keep typing the value yourself.

For RSUs and ESPP, add the whole grant (total units, months it vests over, and any cliff) and
the vested units follow the calendar: only vested units count, priced like any US or Indian
share, and Accounts shows the rest as "unvested · not counted". Once units vest, "Record N
vested" turns each vest date into a tax lot: type the cost per unit in rupees from your
employer's vest confirmation (the latest price is filled in), or Cancel to write nothing.

![Recording vested RSU units as tax lots](img/rsu-record-vested-phone.png)

![Searching the fund list on the device](img/instrument-picker-phone.png)

## "As of"

Every market value carries the date of the price it uses, such as "as of 5 Dec". Prices are
closing prices, so a value "as of" yesterday is normal on a weekday morning.

## Stale prices

If the newest price list is more than 36 hours old, values show **⚠ price stale · as of …**.
The figures are still right for that date; they just aren't today's. This usually clears by
itself after the next daily download. If it doesn't, tell whoever runs your server.

![A stale price on the Accounts screen](img/price-stale-phone.png)

## Manual values

When there is no price or rate for something (a flat, a car, or a fund before the first price
list arrives), NetWorth uses the value you typed. A holding with a code and units switches to the
market price as soon as one exists, and falls back to your typed value if the code can't be
found.

![A fund saved with a typed value before prices arrive](img/manual-value-phone.png)

## Estimated values

PPF, EPF, Sukanya Samriddhi, NSC, KVP, SCSS, fixed and recurring deposits grow on their
own between your updates. NetWorth starts from the value you last typed, with its date, and
adds the interest the scheme pays: at the declared government or EPFO rate, or at the rate
you entered for a deposit. The row says `estimated from rates to 30 Nov`. Once the newest
declared rate is older than today, it says `estimated · latest rate assumed`.

Typing a value from your passbook or statement always wins: the estimate starts again from
it. A deposit needs its rate and start date before it can grow; without them its typed value
stays as it is. Home notes when any figure is an estimate.

![Estimated rows on Accounts: a PPF, an RSU grant, a won chit and a car](img/estimated-accounts-phone.png)

On a computer each caption sits in the **As of** column.

![Estimated rows on a wider screen](img/estimated-accounts-desktop.png)

Money you lent grows by its interest rate (simple, or compounded yearly if you choose), and
each repayment you record against it pays off interest first, then the amount lent. A chit
fund adds one instalment a month until its last month, or until the month you took (or will
take) the prize. After the prize the chit counts as ₹0 (the prize is in whichever account you
put it in), and the instalments still to pay count against your net worth, falling each month:
Accounts lists them under Loans & Debts as "*name* · instalments left".
These rows say
`estimated from schedule to 13 Dec`.

A vehicle can lose value on a curve. A new vehicle starts with declining balance at 15% a
year: it loses 15% of each year's opening value, spread evenly through the year, so it never
reaches zero. Straight line loses the same share of the typed value every year and stops at
₹0. The row says `estimated · depreciated from 1 Jan 2025`, the date of the value you typed.
Pick **None** under Depreciation to keep the value as you type it.
