# ADR-0028: Expenses in any currency, settled in dollars, with estimated dollars

**Status:** Accepted (Scott, 2026-12-23)
**Date:** 2026-12-23
**Deciders:** Scott
**Amends:** the "no multi-currency" rule in `CLAUDE.md` and SPEC §13
**Context:** #603; grill record `docs/plans/2026-12-23-expense-currency/grill.md`.

## Decision

An Expense may be entered in the currency paid, in dollars, or both. Every calculation still uses one dollar amount. When the dollars are blank, the app fills in an **estimate** from a public daily rate for the expense's date, and that estimate counts in balances until someone enters the real dollars. If nobody does, settle-up uses the estimate.

Settlements, budgets and Item Costs stay in dollars. Nobody is asked for a rate, and cash withdrawals are not tracked.

## Why

- People know the local amount or the dollar amount, never the rate. Rates differ by bank and merchant.
- A public rate is close enough for friends settling up. A guessed one was about 13% off on a real trip.
- One dollar amount keeps settle-up, budgets and summaries unchanged.

## Considered and rejected

- **Saved rates per trip, or a typed rate.** Asks for the one number nobody has.
- **Leave blank dollars out of balances.** "Left to spend" would be wrong mid-trip, when it matters most.
- **Track withdrawals or a cash balance.** Withdrawing creates no debt; the purchase does. A cash ledger is wrong as soon as one coin isn't logged.
- **Multi-currency balances.** More to understand, for no benefit once people pay each other back in dollars.

## Consequences

- Waypoint gains an outside dependency for rates. It gets only a currency and a date, and an expense must still save when it is down.
- An expense can briefly have no dollar amount. Every reader must treat that as not counted, not as an error.
- ATM fees and bank markup are not in an estimate. They can be logged as their own expense.
