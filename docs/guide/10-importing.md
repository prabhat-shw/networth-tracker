# Importing statements

You don't have to type every fund and share by hand. NetWorth can read the statements you
already get: a consolidated account statement (CAS), your broker's export, your bank's export,
or the net-worth spreadsheet some households kept before the app.

Open **Accounts** and tap **Import a spreadsheet** at the top. Then **Choose a file**.

![The import screen, before a file is chosen](img/import-pick-phone.png)

## Your statement stays on your device

Statements are among the most private files you own, so the import works differently from
everything else:

- **The file is read on your device.** It is never uploaded, not to the server and not to
  anyone else. No part of it, not even its name, leaves your phone or computer.
- **A PDF password is used once, here.** It opens the file in your browser and is then
  forgotten. It isn't saved, it isn't sent anywhere, and you type it again next time.
- **Only what you confirm is saved**, and it is locked on your device like anything you add
  by hand. The server receives the same scrambled data it always does.
- **Nothing is saved until you say so.** You see every row first and can leave any of them out.

## What you can import

- **A CAS (PDF)** from CAMS and KFintech (one combined statement), NSDL or CDSL: your mutual
  funds and demat holdings, with their transactions.
- **A broker export (.csv)**: a Zerodha holdings or tradebook file, or a Groww holdings file.
- **A bank statement (.csv)** from any bank: the transactions and latest balance of one bank
  account.
- **The interim net-worth spreadsheet (.xlsx)**: every row of its **Holdings** tab.

Files can be up to 20 MB. Other kinds of file (an old binary `.xls`, a PDF that isn't one of
these statements) are turned away with a message rather than guessed at. If a file is too big
or takes too long to read, choose a shorter period and try again.

## A CAS

Ask CAMS, KFintech, NSDL or CDSL to email you a **detailed** CAS. A statement that starts from
when you first invested gives the best result (see *Tax lots* below).

A CAS arrives locked with a password, usually your PAN in capital letters. NetWorth asks for
it. If it's wrong you'll see "That password doesn't open this PDF" and can try again; **Choose
another file** goes back.

![Asking for the CAS password](img/import-password-phone.png)

Each fund folio becomes one mutual fund, and each share or fund in a demat account becomes one
holding. A fund NetWorth can't find in the daily price lists is still imported, valued at the
statement's figure.

### Who owns it

A CAS belongs to one person. If the name on it doesn't exactly match a member's name in the
app, you'll see **Names to confirm**: pick the member once and every row of that statement
follows. To record a joint holding, edit its owners after importing.

![Reviewing a CAS before anything is saved](img/import-review-phone.png)

### Tax lots

When the statement covers a fund from its very first purchase, NetWorth works out the tax lots
(what you bought, when, and for how much) and shows **Tax lots from the statement**. If it
starts later, you'll see **No tax lots**, ending "lots need a statement from inception". The
holding and its transactions are still imported; only the lots are missing. Download a CAS
from inception and import it again to fill them in.

Stamp duty and STT lines aren't added to a lot's cost, so a lot can be a few paise below what
you paid. Lots bought by 31 January 2018 need that day's value added by hand, and the review
tells you so.

## A broker export

Download the export from your broker's website and choose it. A Zerodha holdings, Zerodha
tradebook or Groww holdings file is recognised by its columns.

- **A holdings export** shows what you hold today, valued from the file. It has no purchase
  dates, so it brings no tax lots. Its holdings are recorded as yours alone; change the owners
  afterwards if they're shared.
- **A tradebook** lists every buy and sell. NetWorth replays them to get your units, your
  transactions and, if the tradebook starts at your first trade, your tax lots. Brokerage and
  charges aren't in the file, so they aren't counted.

If you use both, **import the tradebook first, then the holdings**: the tradebook brings the
lots, and the holdings bring today's figures without removing them.

## A bank statement

A bank statement doesn't create anything new. It adds its transactions to a bank account you
already have in NetWorth and brings its balance up to date. Add the account in **Accounts**
first if it isn't there.

### Matching the columns

Banks lay out their files differently, so the first time you import one, NetWorth shows
**Match the columns**. Usually it has already recognised them and only needs the **Date
format**; for a layout it doesn't know, say what the file is and pick the column for each
field. A preview of three rows shows what will be read, and **Use these columns** stays off
until everything needed is chosen.

![Matching a bank file's columns and date format](img/import-mapping-phone.png)

Your choice is remembered **on this device only**, for files with the same columns, so next
month's statement goes straight through. It records which column is which and nothing from the
file itself. Another device or another member is asked once more. To start over, use **Forget
these columns**, or **Forget them** on the first import screen.

The same step appears for a broker or spreadsheet file whose columns NetWorth doesn't
recognise.

### Adding the transactions

Pick the bank account (if you have only one, it's already chosen). NetWorth shows how many
transactions are new and how many are already in the app, and what the balance becomes. Lines
it couldn't read are listed by line number and left out. Tap **Add … transactions**.

![Adding a bank statement to a bank account](img/import-bank-phone.png)

The balance only changes if the statement is as recent as the account's current value or
newer; an older statement adds its transactions and says why the balance stays. An overdrawn
closing balance isn't used. Each transaction keeps the first 120 characters of the bank's
description.

Chose the wrong account? The transactions are ordinary ones: delete them from that account's
sheet in **Accounts**.

## The interim spreadsheet

If your household kept the net-worth spreadsheet, save it as `.xlsx` and choose it. NetWorth
reads its **Holdings** tab. The example rows are skipped. A goal name it doesn't know becomes a
new goal and asks only for a target amount and date. A row it can't understand is shown with
the reason: fix it in the spreadsheet and choose the file again, or import the rest without it.

## Reviewing and confirming

Every import except a bank statement ends in the same review. Each row says what will happen:

- **New**: added as a new holding.
- **Updates an existing record**: the same holding is already in the app; its value and units
  are brought up to date. Its owners and goals stay as they are in the app.
- **Already up to date**, or **Skipped: the app's value is newer**: nothing changes.
- **Matches several records**: pick the one it is, or add it as a new record.
- **Can't import**: the reason is shown. Add it by hand later, or choose a newer statement.

Tap **Skip row** on anything you don't want, then **Import … rows**. The rows sync to the rest of the
household like anything you add, and **See them in Accounts** takes you there.

![The summary after an import](img/import-done-phone.png)

## Importing again

Import next month's statement the same way. NetWorth recognises what it already has: a
holding is updated, not added twice, and a transaction already in the app isn't added again.
An import only ever adds transactions; it never changes or deletes one you already have. If an
import stops part-way, choose the same file again and it picks up where it left off.
