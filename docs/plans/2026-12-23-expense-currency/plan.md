# Expense Currency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use svw:executing-plans (one session) or svw:subagent-driven-development (helpers) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An expense can be entered in the currency paid, in dollars, or both, and blank dollars are estimated from that date's public rate.

**Architecture:** PocketBase owns the dollars. The expense hooks work out `amount_usd` and each person's dollar share on every write, so the app, the connector and a connector undo all get the same answer. Every existing calculation keeps reading `amount_usd` and `split_data`, both always in dollars. A cron job fills in estimates that had no rate at save time.

**Tech Stack:** PocketBase 0.27.2 JS hooks, SvelteKit 2 / Svelte 5, Vitest, Playwright. No new package.

**Spec:** `docs/plans/2026-12-23-expense-currency/grill.md`

**Intent sources:** `docs/adr/0028-expenses-in-any-currency-settled-in-dollars.md`, `docs/adr/0014-*.md` (Paid Moment), `docs/adr/0025-*.md` (connector writes), `CONTEXT.md` (Expense, Estimated Dollars, Settlement)

**Run:** `E2E_SLOT=3 pnpm verify:visual /trips/{slug}/expenses` for screens at 375 and 457. Roles: the `rules-*@e2e.test` accounts of `/api/dev/rules-fixture` through `/api/dev/auth-bypass` (owner, co-owner, traveler, viewer).

## Global Constraints

- Nobody is ever asked for an exchange rate, and none is shown as a field.
- `amount_usd` and `split_data` stay in dollars. No balance on an existing trip changes.
- Settlements, budgets and Item Costs stay in dollars.
- The rate service gets a currency and dates only: no names, trip, amount or custom headers.
- An expense must save when the rate service is down.
- No test calls the network. The service address comes from `WAYPOINT_RATES_URL`.
- Dollar-only expenses look the same as today.
- Migrations are append-only. Never run anything here against :8090 or production.
- Hook callbacks can't see file-scope names: load modules inside with `require(`${\_\_hooks}/…`)`.

## Stored fields (new, on `expenses`)

| Field               | Type                         | Meaning                                                               |
| ------------------- | ---------------------------- | --------------------------------------------------------------------- |
| `local_amount`      | number, optional, min 0      | Amount paid, in `local_currency`. 0 = dollars only                    |
| `local_currency`    | text, optional, `^[A-Z]{3}$` | Never `USD`                                                           |
| `dollars_estimated` | bool                         | `amount_usd` came from a rate, or is still missing                    |
| `split_local`       | json, optional               | `{amounts: {memberId: number}}`: shares as typed, in `local_currency` |

`amount_usd` becomes optional with min 0. **No estimate yet** means `local_amount > 0 && amount_usd === 0`; it needs no flag of its own, and every sum already counts it as nothing.

## Choices the spec left open

- **Rate source:** Frankfurter v2, checked 2026-12-25: free, no key, open source. `GET ?from=<date-7>&to=<date>&base=MXN&quotes=USD` returns daily rows oldest first; use the last. The 7-day window covers gaps.
- **Future dates:** the service returns `[]` for them, so ask for `min(expense date, today UTC)`.
- **Missing estimates:** a cron job every 15 minutes.
- **Smallest estimate:** $0.01, so a tiny purchase never reads as missing.
- **Leftover cents:** round shares down, then the payer gets the rest. If the payer has no share, the largest share gets it, so nobody outside the split owes money.
- **Import:** it has never restored expenses, by design (`export.ts` header: members can't be rebuilt). The export file carries the new fields; import still skips the ledger. This narrows story 14 and is on the approval page.

## Review Focus

1. An expense opened from an item's "Log payment" carries a dollar amount while the person's last currency was pesos: the form opens in dollars. (Task 5)
2. The connector sets real dollars over an estimate, then the person says "undo that": it is an estimate again, not a frozen real amount. (Task 7)
3. A member with a typed local share is removed and reassigned: the typed share moves too, so the next edit doesn't bring them back. (Task 3)
4. Someone in a split was later made a viewer: an estimate can still be filled in, and nobody new who is a viewer can be added. (Task 3)
5. The only expense has no estimate yet: the page doesn't say "All squared up!". (Task 6)

---

### Task 1: The dollar rules

**Files:**

- Create: `backend/pb_hooks/expense-dollars.js` (CommonJS, plain values only, like `phase-layout.js`)
- Test: `src/lib/money/expense-dollars.test.ts` (load the module as `src/lib/itinerary/phase-layout.test.ts` does)

**Interfaces:**

- Produces:
  - `toDollars(localAmount: number, rate: number): number`
  - `rateDate(date: string, todayUtc: string): string` (both `YYYY-MM-DD` or longer)
  - `resolveDollars(next, prev, sent, rateFor): { amountUsd: number, estimated: boolean } | { error: string }`
    - `next: { localAmount, currency, date, amountUsd }`; `prev`: the same plus `estimated`, or `null` on create
    - `sent: 'value' | 'blank' | 'absent'`: what the request did with the dollars
    - `rateFor: () => number | null`, called only when an estimate is needed
  - `dollarShares(typed: Record<string, number>, amountUsd: number, payerId: string): Record<string, number>`

- [ ] **Step 1: Write the failing tests**

```ts
const MXN = { localAmount: 750, currency: 'MXN', date: '2026-12-20', amountUsd: 0 };
const est = { ...MXN, amountUsd: 37.5, estimated: true };
const real = { ...MXN, amountUsd: 41, estimated: false };
const rate = (n: number | null) => vi.fn(() => n);

// toDollars
expect(toDollars(750, 0.05)).toBe(37.5);
expect(toDollars(1, 0.00006)).toBe(0.01);
// rateDate
expect(rateDate('2027-03-01', '2026-12-25')).toBe('2026-12-25');
expect(rateDate('2026-12-20 00:00:00.000Z', '2026-12-25')).toBe('2026-12-20');

// resolveDollars, one test per line
// dollars only: as today, no rate asked for
// { ...MXN, localAmount: 0, currency: '', amountUsd: 20 }, null, 'value'  -> { 20, false }, rateFor not called
// local only                     MXN, null, 'blank', rate 0.05            -> { 37.5, true }
// both                           { ...MXN, amountUsd: 41 }, null, 'value' -> { 41, false }, rateFor not called
// no rate                        MXN, null, 'blank', rate null            -> { 0, true }
// neither amount                 all zero, null, 'blank'                  -> { error: 'Enter an amount.' }
// amount without currency        { ...MXN, currency: '' }                 -> { error: 'Pick a currency.' }
// currency without amount        { ...MXN, localAmount: 0 }               -> { error: 'Enter an amount.' }
// USD as a local currency                                                 -> { error: 'Enter dollars as dollars.' }
// estimate, nothing relevant changed   est, 'absent' and 'blank'          -> { 37.5, true }, rateFor not called
// estimate, amount / currency / date changed (3 tests), rate 0.06         -> recalculated, rateFor called once
// real dollars replace an estimate     est, 'value' 41                    -> { 41, false }
// real dollars stay when amount or date changes   real, 'absent'          -> { 41, false }, rateFor not called
// real dollars cleared                 real, 'blank', rate 0.05           -> { 37.5, true }
// local removed from an estimate without giving dollars                   -> { error: 'Enter the dollars.' }

// dollarShares
expect(dollarShares({ a: 250, b: 250, c: 250 }, 10, 'b')).toEqual({ a: 3.33, b: 3.34, c: 3.33 });
expect(dollarShares({ a: 500, b: 250 }, 10, 'z')).toEqual({ a: 6.67, b: 3.33 }); // payer not in the split
expect(dollarShares({ a: 500, b: 250 }, 0, 'a')).toEqual({ a: 0, b: 0 }); // no estimate yet: keys stay
```

Plus a property test over 200 seeded cases: the shares are never negative and add up to `amountUsd` exactly, in cents.

- [ ] **Step 2:** `pnpm test:unit --run src/lib/money/expense-dollars.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the module.** Do share arithmetic in whole cents. "Date changed" compares the first 10 characters.
- [ ] **Step 4:** Same command. Expected: PASS, no skips.
- [ ] **Step 5: Commit** `feat(#603): rules for dollars and estimates`

### Task 2: Fetching a rate, and a stand-in for tests

**Files:**

- Create: `backend/pb_hooks/expense-rates.js`, `scripts/rates-stub.mjs`
- Modify: `scripts/backend-harnesses.sh`, `scripts/e2e-clean-pb.sh` (start the stub, export `WAYPOINT_RATES_URL`, stop it on exit), `.env.example`
- Test: `src/lib/money/expense-rates.test.ts`

**Interfaces:**

- Consumes: `rateDate` from Task 1.
- Produces:
  - `rateFor(app, currency, date, deps?): number | null`; throws `Error('unknown-currency')` when the service answers 422. `deps: { send, env, todayUtc, nowMs }`, defaulting to the PocketBase globals (the seam `digest-core.js` uses).
  - `clearOutage(app): void`
  - Stub on port `8297 + E2E_SLOT`: MXN 0.05, JPY 0.0067, KES 0.0077; `ZZZ` answers 422; `XOF` always answers 503; `POST /set?currency=XOF&rate=0.0018` changes an answer.

- [ ] **Step 1: Write the failing tests** with a fake `send`:
  - asks for exactly `from=2026-12-13&to=2026-12-20&base=MXN&quotes=USD` with a timeout of 3 seconds and no headers
  - returns the rate of the last row; `[]` gives `null`; 503 gives `null`; a thrown error gives `null`; 422 throws `unknown-currency`
  - a rate of 0, a negative or a non-number gives `null`
  - after a failure (503 or a throw, not `[]`), a second call within 60 seconds returns `null` without calling `send`; after `clearOutage` it calls again
- [ ] **Step 2:** `pnpm test:unit --run src/lib/money/expense-rates.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Keep the outage time in `app.store()`. The pause matters because a connector commit saves up to 50 records in one transaction, and each must not wait 3 seconds. Default address: `https://api.frankfurter.dev/v2/rates`.
- [ ] **Step 4:** Same command: PASS. Then `E2E_SLOT=3 bash scripts/backend-harnesses.sh money`: all pass, and the stub's port is free afterwards (`lsof -i :8300` prints nothing).
- [ ] **Step 5: Commit** `feat(#603): fetch a daily rate, with a stand-in for tests`

### Task 3: Store it

**Files:**

- Create: `backend/pb_migrations/0094_expense_currency.js`
- Modify: `backend/pb_hooks/expenses.pb.js`, `backend/pb_hooks/members.pb.js:915-990`, `src/lib/server/mcp/writes/registry.ts` only if `mcp-writes-registry.spec.ts` asks for it
- Test: `backend/test-money.mjs`, `backend/test-members.mjs`

**Interfaces:**

- Consumes: Tasks 1 and 2.
- Produces the write contract every client uses:
  - `amount_usd > 0` means real dollars. Sent blank or 0 with a local amount means "estimate it". Left out of an update means "no change".
  - `dollars_estimated: true` in a request also means "estimate it". Clients otherwise never set it; the server decides.
  - By-amount split of a local expense: send `split_local`. The server writes `split_data`. An equal split clears `split_local`.

- [ ] **Step 1: Capture the reference.** Before changing anything, run the money, members and rules harnesses and keep their pass counts. Every existing assertion must still pass unedited.
- [ ] **Step 2: Write the failing harness checks** in `test-money.mjs`:
  - local only: 750 MXN is stored as 37.5 and estimated; both: the given dollars are kept; neither: 400 `Enter an amount.`
  - an edit to the description alone leaves an estimate as it was, after changing the stub's rate
  - a new local amount recalculates; real dollars replace the estimate; a later local edit leaves them alone; blanking them estimates again
  - by-amount: `split_local {a: 500, b: 250}` gives `split_data` shares that add up to `amount_usd`; shares that don't add up to 750 give 400; changing the dollars derives the shares again
  - a currency of `ZZZ` with no dollars: 400 `"ZZZ" isn't a currency Waypoint knows.`; with dollars given: saved
  - two local expenses in one `/api/batch` call are both estimated
  - an XOF expense saves with `amount_usd` 0; set the stub's rate; run the job with `POST /api/crons/expense_estimates` as superuser; it now has dollars
  - Review Focus 4: a pending by-amount expense whose member became a viewer is still filled in; adding a different viewer to a split is still refused
  - only the creator can add the real dollars, as today

  In `test-members.mjs`, Review Focus 3: remove a member and reassign to another; `split_local` and `split_data` both name the new member, with the shares summed.

- [ ] **Step 3:** `E2E_SLOT=3 bash scripts/backend-harnesses.sh money members`. Expected: the new checks FAIL, the old ones PASS.
- [ ] **Step 4: Implement.**
  - Create and update request hooks: read `e.requestInfo().body` for `sent`, call `resolveDollars`, set the fields and derive the shares, all before the existing split check. That check stays as it is.
  - `cronAdd('expense_estimates', '*/15 * * * *', …)`: call `clearOutage`, then handle up to 100 expenses with `local_amount > 0 && amount_usd = 0`. One that fails is logged and skipped.
  - In the validate hook, skip member ids that were already in the stored split.
  - In `members.pb.js`, `transferSplitParticipation` does the same rewrite to `split_local`.
- [ ] **Step 5:** `E2E_SLOT=3 bash scripts/backend-harnesses.sh money members rules tiling deploy-rehearsal`. Expected: all pass, with at least the Step 1 counts.
- [ ] **Step 6: Commit** `feat(#603): expenses hold a local amount and estimated dollars`

### Task 4: Currencies and how amounts read

**Files:**

- Create: `src/lib/money/currencies.ts`, `src/lib/money/expense-amount.ts`
- Modify: `src/lib/money/types.ts` (the four fields on `Expense`, optional), `src/lib/money/linked-expenses.ts`
- Test: `src/lib/money/currencies.test.ts`, `src/lib/money/expense-amount.test.ts`, `src/lib/money/linked-expenses.test.ts`, `src/lib/money/debt-simplify.test.ts`

**Interfaces:**

- Produces:
  - `CURRENCIES: string[]`: Frankfurter's live `type: "currency"` codes on 2026-12-25, without USD, XDR and CNH
  - `currencyForCountry(code: string): string | null` (static ISO country map, any letter case)
  - `currencyName(code): string` and `currencyDigits(code): number`, both from `Intl`
  - `localCurrencies(phases: { country_code?: string }[]): string[]` (unique, trip order, no USD)
  - `lastCurrency(expenses: Expense[], memberId: string): string` (that member's newest by `created`; `'USD'` if none)
  - `expenseAmount(e): { main: string; local: string }`
  - `expenseAmountText(e): string` (one line, for the connector)
  - `estimateNote(expenses): string`
  - `ItemPaidSummary` gains `estimated: boolean`

- [ ] **Step 1: Write the failing tests**

```ts
expect(currencyForCountry('mx')).toBe('MXN');
expect(
	['KE', 'TZ', 'ZM', 'BW', 'NA', 'IS', 'CO', 'JP', 'HR', 'EC'].map(currencyForCountry)
).toEqual(['KES', 'TZS', 'ZMW', 'BWP', 'NAD', 'ISK', 'COP', 'JPY', 'EUR', 'USD']);
expect(currencyForCountry('')).toBeNull();
// every mapped value is USD or in CURRENCIES
expect([currencyDigits('JPY'), currencyDigits('MXN'), currencyDigits('KWD')]).toEqual([0, 2, 3]);

expect(expenseAmount(dollarsOnly20)).toEqual({ main: '$20.00', local: '' });
expect(expenseAmount(estimated)).toEqual({ main: '~$37.50', local: '750 MXN' });
expect(expenseAmount(realWithLocal)).toEqual({ main: '$41.00', local: '750 MXN' });
expect(expenseAmount(noEstimate)).toEqual({ main: 'No estimate yet', local: '750 MXN' });
expect(expenseAmountText(estimated)).toBe('~$37.50 (750 MXN)');

expect(estimateNote([dollarsOnly20, realWithLocal])).toBe('');
expect(estimateNote([estimated])).toBe('Some expenses are estimates, so this may shift.');
expect(estimateNote([noEstimate])).toBe("1 expense has no estimate yet and isn't counted.");
expect(estimateNote([noEstimate, noEstimate])).toBe(
	"2 expenses have no estimate yet and aren't counted."
);
```

In `debt-simplify.test.ts`: adding a `noEstimate` expense, equal or by amount, leaves every balance unchanged. No existing case is edited.

- [ ] **Step 2:** `pnpm test:unit --run src/lib/money`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Local amounts use `Intl.NumberFormat('en-US')`, with decimals only when there are some ("1,250.50 MXN").
- [ ] **Step 4:** Same command and `pnpm check`. Expected: PASS, 0 errors.
- [ ] **Step 5: Commit** `feat(#603): currency list and expense amount wording`

### Task 5: The form

**Files:**

- Modify: `src/lib/money/components/ExpenseForm.svelte`, `src/lib/money/build-split-data.ts`, `src/routes/(app)/trips/[slug]/expenses/+page.server.ts`, `src/routes/(app)/trips/[slug]/expenses/+page.svelte`
- Test: `src/lib/money/build-split-data.test.ts`, create `tests/e2e/expense-currency.spec.ts`

**Interfaces:**

- Consumes: Task 3's write contract; `localCurrencies`, `lastCurrency`, `currencyName`, `currencyDigits`, `CURRENCIES`.
- Produces: form fields `amount_usd`, `local_amount`, `local_currency`, `split_local`. A dollars-only post is the same as today plus an empty `local_currency`. An action that receives no `local_currency` at all (an old cached page) leaves the local fields alone.

Layout:

- Above the amount, chips: `USD`, then each local currency, then `More`, which opens a full `<select>`. A dollars-only trip shows `USD` and `More`.
- The big amount field is in the chosen currency (`Amount (MXN)`), keeping the id `expense-amount`.
- With a local currency, a second field: label `Dollars, if you know them`, hint `Leave blank and we'll estimate it.` An estimate shows as its placeholder (`~37.50`), never as its value.
- By-amount shares and "Remaining" use the chosen currency.
- Changing currency keeps the typed number. Going back to USD uses the dollars field if it has a value.

- [ ] **Step 1: Write the failing e2e tests** (own trip, one phase with `country_code: 'MX'`):
  - MXN chip, 750, blank dollars, save: the list shows `~$37.50` and `750 MXN`
  - open it: the dollars field is empty; enter 41 and save: `$41.00`, and the balance follows
  - the next new expense opens on MXN; another member's opens on USD
  - Review Focus 1: `?action=add&amount=20` after a peso expense opens on USD with 20
  - by-amount in MXN: 500 and 250 save; 500 and 100 show 150 MXN remaining and are refused
  - a dollars-only expense saves and shows `$20.00` with no second line
- [ ] **Step 2:** `E2E_SLOT=3 pnpm test:e2e:clean expense-currency.spec.ts --retries=0`. Expected: FAIL on the missing chip.
- [ ] **Step 3: Implement.** `load` also fetches the trip's phases (`country_code`, `start_date`). Include the currency and both amounts in the form's unsaved-changes snapshot.
- [ ] **Step 4:** `E2E_SLOT=3 pnpm test:e2e:clean expense-currency.spec.ts m3-money.spec.ts paid-moment.spec.ts expense-sheet-stays-closed.spec.ts --retries=0`. Expected: PASS with no skips. The three existing specs are not edited.
- [ ] **Step 5: Commit** `feat(#603): enter an expense in the currency you paid`

### Task 6: Everywhere an expense shows

**Files:**

- Modify: `src/routes/(app)/trips/[slug]/expenses/+page.svelte` (both lists), `src/lib/money/components/SettleUpFlow.svelte`, `src/routes/(app)/trips/[slug]/items/[itemId]/+page.server.ts:90-94`, `src/lib/itinerary/item-page.ts:104-122`
- Test: `src/lib/itinerary/item-page.test.ts`, `tests/e2e/expense-currency.spec.ts`

**Interfaces:**

- Consumes: `expenseAmount`, `estimateNote`, `ItemPaidSummary.estimated`.

- [ ] **Step 1: Write the failing tests.** Unit: the payment row reads `Paid ~$37.50` when any linked expense is an estimate, `Paid` when the total is 0, and `Paid $41.00` as today. E2e: settle-up shows the estimate note and still records the payment; the note is gone when every amount is real; entering real dollars after a recorded settlement leaves that settlement as it was and shows the difference as a new balance; Review Focus 5: a trip whose only expense has no estimate shows the note and not `All squared up!`.
- [ ] **Step 2:** Run both. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** The local amount goes under the dollars in `text-xs text-ink-muted`. One `estimateNote` line sits under the balance cards and one in the settle-up list.
- [ ] **Step 4:** Run both again. Expected: PASS. Then `E2E_SLOT=3 pnpm verify:visual` of the expenses page and the open form at 375 and 457, saved for Scott's sweep.
- [ ] **Step 5: Commit** `feat(#603): show local amounts and estimates`

### Task 7: The AI connector

**Files:**

- Modify: `src/lib/server/mcp/writes/{registry,compile,preview,revert}.ts`, `src/lib/server/mcp/tools/{get-item,get-money,search,what-changed}.ts`
- Test: the matching `*.test.ts` files, `tests/e2e/mcp-writes.spec.ts`

**Interfaces:**

- Consumes: Task 3's write contract, `expenseAmountText`, `estimateNote`, `CURRENCIES`. In `registry.ts` import by relative path (Playwright loads it).
- Produces: writable fields `local_amount`, `local_currency`, `split_local`. `dollars_estimated` is never writable by the AI.

- [ ] **Step 1: Write the failing tests**
  - `registry`: a create with neither amount is refused; an unknown currency is refused; the `amount_usd` hint says to leave it out when the person gave only the local amount, and never to convert it
  - `compile`: an update that sets `amount_usd` on an estimated expense also carries `dollars_estimated`, before `true`, after `false`
  - `preview`: a create with only a local amount shows `750 MXN` and `Dollars: estimated when saved`; `split_local` names the members
  - `inverseOf`: an expense change whose `after.amount_usd` is blank still counts as unchanged when the current record is an estimate
  - reads: `get_item`, `search` and `what_changed` print `~$37.50 (750 MXN)`; `get_money` adds the estimate note when there is one
  - e2e: create from pesos and commit; Review Focus 2: set real dollars, commit, undo, and the record is `~$37.50` and estimated again
- [ ] **Step 2:** `pnpm test:unit --run src/lib/server/mcp`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Add the new fields to each tool's `fields:` list.
- [ ] **Step 4:** Same command, then `E2E_SLOT=3 pnpm test:e2e:clean mcp-writes.spec.ts mcp-writes-registry.spec.ts mcp-tools.spec.ts --retries=0`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(#603): local currency through the AI connector`

### Task 8: Export and docs

**Files:**

- Modify: `src/lib/portability/{export,types}.ts`, `CONTEXT.md:121`, `README.md:121`, `docs/SPEC_BACKLOG.md:171,310`
- Test: `src/lib/portability/export.test.ts`, `src/lib/portability/import.test.ts`

- [ ] **Step 1: Write the failing tests.** Exported expenses carry `local_amount`, `local_currency`, `dollars_estimated` and `split_local`; a dollars-only expense exports `0`, `''`, `false`, `null`. A file with the new fields and an old file without them both import with no errors. The public export still has `expenses: []`.
- [ ] **Step 2:** `pnpm test:unit --run src/lib/portability`. Expected: the export test FAILS.
- [ ] **Step 3: Implement.** Keep `_waypoint_version: 1`. Docs: drop "(not built)" from Estimated Dollars; the other lines say "multi-currency balances", with a pointer to ADR-0028.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(#603): export keeps the local amount; docs`

### Task 9: Prove the whole thing

- [ ] **Step 1:** `pnpm check && pnpm lint && pnpm test:unit --run`. Expected: 0 errors, no failures.
- [ ] **Step 2:** `E2E_SLOT=3 bash scripts/backend-harnesses.sh`. Expected: `All 14 harnesses passed.`
- [ ] **Step 3:** `E2E_SLOT=3 pnpm test:e2e:clean`. Expected: no failures. A skip or a pass on retry is named and explained.
- [ ] **Step 4:** Final review against the spec, ADR-0028 and Review Focus. Fix once; anything left goes in the report.
- [ ] **Step 5:** Scott's sweep of the Task 6 pictures, then `svw:finishing-a-development-branch`. No deploy. After the next deploy, check that one real peso expense gets an estimate: that is the first call from the server to the rate service.
