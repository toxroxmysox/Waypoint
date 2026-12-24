# Expense currency: grill record

Source: [#603](https://github.com/toxroxmysox/Waypoint/issues/603) · Date: 2026-12-23 · ADR: [0028](../../adr/0028-expenses-in-any-currency-settled-in-dollars.md)

## Problem Statement

An Expense can only be entered in dollars. Abroad, you know what you paid in local currency, or you know the dollars from a card statement, and you never know the rate. On one past trip people converted by hand, put the local amount and rate in the title, and added a made-up "exchange-rate difference" expense. The guessed rate was about 13% off, and with uneven splits the correction landed on the wrong people.

## Intent & Success Criteria

Log what you know at the moment you know it, and let settle-up be close enough without anyone doing conversion math.

- An Expense can be saved with only a local amount, only dollars, or both.
- Nobody is ever asked for an exchange rate.
- A trip abroad needs no rates in titles and no correction expense.
- Settle-up works even if nobody ever fills in the real dollars.
- No balance on any existing trip changes.

## User Stories

1. As a traveler reading my card statement, I want to enter an expense in dollars, so that it works exactly as today.
2. As a traveler at the table, I want to enter the local amount and leave dollars blank, so that I can log it before the charge posts.
3. As a traveler, I want blank dollars filled with an estimate, so that balances and "left to spend" include the expense.
4. As a traveler, I want to add the real dollars later, so that the estimate is replaced.
5. As a group, we want settle-up to use estimates that were never replaced, so that one forgotten charge doesn't hold us up.
6. As a member settling up, I want one quiet line saying some expenses are estimates, so that I know the total may shift.
7. As a member who already settled, I want recorded settlements left alone when an expense changes, so that any difference shows as a new balance.
8. As a traveler paying cash, I want to log the purchase like any other expense, so that I don't have to track the ATM withdrawal.
9. As a payer splitting unevenly, I want to type shares in the currency I entered, so that they match the receipt.
10. As a traveler abroad, I want one tap to switch to the local currency and my last choice remembered, so that a catch-up session is quick.
11. As a member, I want to see dollars first with the local amount beneath, and "~" on estimates, so that I can tell which are real.
12. As a traveler with no rate available, I want the expense saved anyway, so that nothing is lost.
13. As a member using the AI connector, I want to add and read expenses in local currency, so that it matches the app.
14. As an organizer, I want export and import to keep the local amount, its currency and whether dollars are an estimate.
15. As a member of a dollars-only trip, I want nothing to look different.

## Decisions

- **Each Expense stands alone.** It holds an optional local amount and currency, plus dollars. At least one amount is required. No saved rates, no rate field, nothing prefilled.
- **Dollars drive every calculation.** Balances, budget and summaries keep reading the one dollar amount, whether real or estimated.
- **Blank dollars become an estimate** from the public daily rate for the expense's date. This reverses #603's "no live exchange-rate service" (ADR-0028). Only currency and date are sent.
- **An estimate does not drift.** It is recalculated only when the local amount, currency or date changes. Entering real dollars replaces it; later edits to the local amount or date then leave the dollars alone.
- **No rate available:** the expense saves, shows "no estimate yet", and counts for nothing until the app fills it in.
- **Cash withdrawals are not tracked.** Withdrawing turns your dollars into your own local cash, so no debt exists until you buy something. An ATM fee can be logged as its own expense.
- **Changing an expense after settling up is allowed.** Settlements are never rewritten.
- **Settling with estimates is allowed,** with one quiet line. No "Needs dollars" filter or reminders.
- **Settlements are dollars only.**
- **Editing rights are unchanged.** Anyone who can edit the expense today can add the dollars.
- **Uneven splits** are typed in the currency the expense was entered in. The typed shares are kept, each person's dollars are derived, and a leftover cent goes to the payer. Dollar shares are derived again when the dollars change.
- **Currency choice:** starts on dollars, one tap to the local currency from the trip's phase countries, a full list behind it, then the last one used on that trip.
- **Display:** dollars are the main number, "~$41" while estimated, with "750 MXN" in small text beneath. Dollar-only expenses look the same as today.

## Testing Decisions

- **Vitest, one pure money module:** given what was entered, a rate or none, and typed shares, return dollars, whether they are estimated, and per-person dollars. Cover leftover cents, currencies with no minor unit, real dollars replacing an estimate, and no rate. Prior art: the debt-simplify and money-summary tests.
- **Settle-up regression:** the same existing expenses give identical balances before and after.
- **PB harness** (`backend/test-money.mjs`): the new fields, "at least one amount", share validation, and an expense with no estimate yet.
- **Export and import round trip** in the existing portability tests, including old exports without the new fields.
- **Playwright:** add a local-currency expense, see the estimate, enter real dollars, see balances follow. The rate service is stubbed; no test calls the network.
- **Visual:** the expense form and list at 375 and 457. Scott sweeps.

## Out of Scope

- Settling up, budgets or Item Costs in other currencies.
- Cash balances, withdrawals, and any way to type a rate.
- Reminders to fill in real dollars.
- Rewriting past expenses that have rates in their titles.
- The offline Outbox (#586). When built, it queues the local amount and currency like any other field.

## Assumptions & Open Questions

- Assumed: Frankfurter v2 (open source, no key) is the rate source. Checked 2026-12-23: it returned 2026-10-10 rates for MXN, KES, TZS, ZMW, BWP, NAD, ISK and COP. The plan confirms its usage terms, weekend dates and recent dates. The public-domain fawazahmed0 dataset is the fallback candidate.
- Assumed: an expense dated in the future (a prepaid stay) uses the latest available rate.
- Assumed: how a missing estimate gets filled later (on page load or by a scheduled job) is the plan's call.
- Assumed: the dollar amount is required today with a 0.01 minimum, so "no estimate yet" needs that relaxed. The plan checks that every reader treats it as not counted.
- #604 (budget basis) changes the same money pages and the connector's money tool. Plan this after #604 lands.
