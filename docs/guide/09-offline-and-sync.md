# Offline and sync

NetWorth works on the device first. Everything you add or change is saved on the device at
once, then synced (encrypted) to your household's server and on to the other members' devices.
A small line near the top says how that is going.

## Syncing and synced

**Syncing…** shows while changes are going out or coming in. On a computer, a quiet **Synced**
line follows, with when it last happened; on a phone, nothing shows when all is well.

## Offline

Without a connection, NetWorth keeps working and says **You're offline: changes save on this
device and sync later**. That is information, not an error: your changes go out by themselves
when the connection returns.

![Offline: changes wait on the device](img/offline-phone.png)

## Opening NetWorth without a connection

Once you have opened NetWorth with a connection, it also opens without one: on a flight, or
when the home server is off. It unlocks the way it always does on this device (by itself, or
with your passphrase, passkey or recovery kit if the app lock is on) and shows what is saved on
the device. Every screen opens offline, including ones you have never opened: the app saves
them the first time it opens online, and again after each update.

If you were signed out from another device, this one finds out the next time it reaches the
server, and then asks you to sign in.

## Changes are waiting

If you have no way back in yet, the server does not take your changes, because losing this
device would lose them. NetWorth says **Changes are waiting: add a recovery method so they can
sync**, with a link to add one. Once you do, the waiting changes go out.

![Changes waiting for a recovery method](img/sync-waiting-phone.png)

## Two people editing

If two members change the same account while one of them is offline, the later change wins on
every device once both are back online.
