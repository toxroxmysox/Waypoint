# Shell and navigation Implementation Plan (#584)

> **For agentic workers:** REQUIRED SUB-SKILL: Use svw:executing-plans (one session) or svw:subagent-driven-development (helpers) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Work inline: no subagent fan-out (plan usage is the limit).

**Goal:** One five-slot bottom nav for both modes, a date strip on the Day page, and large titles that collapse into the bar.

**Architecture:** The tab list, the chrome mode and the trip's landing address are pure functions in `$lib/shell`; `AppShell` feeds them the lifecycle stage and renders what they return. Titles collapse through one shell component plus one `NavBar` prop. No migration, no new dependency.

**Tech Stack:** SvelteKit 2, Svelte 5, Tailwind v4, PocketBase 0.27.2, Vitest, Playwright.

**Spec:** `docs/plans/2026-11-14-shell-nav/grill.md` (read its 2026-12-29 corrections).

**Intent sources:** `docs/adr/0026-navigation-follows-trip-stage.md`, `CONTEXT.md`, `.claude/rules/frontend.md`, `.claude/rules/testing.md`. Sibling `docs/plans/2026-11-15-day-weather/grill.md` expects the Day header's Phase chip row and a large "Now" title.

**Run:** `pnpm verify:visual <route> --widths 375,457,669,951` (seeds its own PB). Specs: `pnpm test:e2e:clean <spec>`; sign-ins come from `.env.local` `E2E_TEST_EMAILS` (owner, traveler, viewer, per `tests/e2e/japan-fixture.ts`). Screens: 375, 457, 669, 951 px wide.

## Branch and delivery

- **Target branch: `release/4.0`**, not `main`. First build session: `git fetch && git push origin origin/main:refs/heads/release/4.0` (only if it does not exist).
- Each PR starts from `origin/release/4.0` and merges back into it. CI runs on every pull request whatever its base, but **not on pushes to `release/4.0`** (`.github/workflows/ci.yml` lists only `main`). So always go through a PR.
- `scripts/deploy.mjs` refuses a commit that is not on `origin/main`, so the release branch cannot be deployed by accident. The version bump (4.0.0) belongs to the release PR, not to these.
- Live bug fixes branch from `main` as usual. Merge `origin/main` into `release/4.0` before each new PR.
- Do not touch `.github/workflows/` (#605 is separate).

**Two PRs, one session each:** PR A = Tasks 1–5 (navigation). PR B = Tasks 6–8 (header). Each leaves a working app.

## Global Constraints

- Bottom nav, both modes: home (Itinerary / Now) · Money · + · More · Stage Slot. Forming trips keep Ideas · Members · Goals · More.
- Stage Slot: planning → "Ideas"; active → "Plan" (in Trip Mode) / "Trip" (in Planning Mode); wrap-up → "Closeout"; closed → "Share".
- Trip Mode icon is the navigation arrow (Now tab and "Trip"). "Plan" uses the Itinerary calendar icon. No clock for the mode.
- Side rail starts at ≥820px; 669px is a wide phone with the bottom nav.
- The mode switch is in memory only. No storage, no cookie.
- moss = Planning, clay = Trip. Write whole Tailwind class names, never interpolated.
- No swipe between days, no fullness dots, no per-tier layouts (#553), no dark mode, no weather, no type tokens (#581), no grouped lists (#582).
- Anything `fixed` to the right edge adds `var(--edge-right)`.
- A removed or renamed label or selector gets its `tests/` assertions fixed in the same commit: `grep -rn '<old text>' tests/ scripts/`.
- The repository is public: no real destinations, dates or people in fixtures, commits or PRs.
- Stage explicit paths; never `git add -A`.

## Review Focus

1. A traveler in Trip Mode taps More → Members → back: the chrome stays clay and Home stays "Now". (Task 1)
2. A second sheet opened from the + (Idea or plan) closes with one back press and leaves no dead history entry. (Task 3)
3. A viewer in wrap-up taps the fifth slot: they land on Docs, not a silent bounce to the Overview. (Task 2)
4. A deep link or reload that restores a scrolled position shows the bar title, not an empty bar. (Task 7)
5. A trip with 1 day, or 30+ days opened on the last one: the strip renders and the selected chip is in view. (Task 6)

---

## PR A: navigation

**Order: 1, 4, 2, 3, 5.** Task 2 opens Task 1's sheet. Task 4 gives Docs and Members their new door before Task 2 takes their tabs away.

### Task 1: Share sheet

A closed trip's Stage Slot is "Share": it sends the public record link without leaving the page. No new page.

**Files:**

- Create: `src/lib/portability/share-sheet.ts`, `share-sheet.test.ts`; `src/lib/portability/components/ShareSheet.svelte`
- Reuse, unchanged: `ShareAffordance.svelte`, `publishStatus` (`archive-visibility.ts`)

**Interfaces (produces):**

```ts
export function recordLink(origin: string, trip: Trip): { status: PublishStatus; url: string }; // url '' without a token
```

`<ShareSheet bind:open slug trip canManage />`, a `BottomSheet` titled "Share".

- [ ] **Step 1:** Unit tests: published with a token → `live` and `{origin}/archive/{token}`; no token → url `''`; `archive_enabled: false` → `unpublished`; a future publish day → `scheduled`.
- [ ] **Step 2:** Build the sheet: `ShareAffordance` with `canManage={false}` (its forms post to the current page, so no publish controls here). When `live`, a "Send link" button calls `navigator.share({ title, url })`, falling back to copy where the browser has no share sheet; a cancelled share is not an error. When the viewer is an organizer, a "Change sharing" link goes to the Overview, where publishing already lives. When not published and not an organizer: "An organizer can publish it." **The sheet never publishes anything.**
- [ ] **Step 3:** `pnpm check && pnpm test:unit --run` → pass. Commit `feat(#584): a share sheet for a closed trip's record`. Its E2E is in Task 2, once the tab opens it.

### Task 2: One nav for both modes

**Files:**

- Modify: `src/lib/shell/nav-tabs.ts`, `nav-tabs.test.ts`
- Modify: `src/lib/shell/components/AppShell.svelte`, `BottomNav.svelte`, `SideRail.svelte`
- Modify: `src/lib/ui/StarIcons.svelte` (icons `navigate`, `check`, `share`)
- Modify: `src/routes/(app)/trips/[slug]/+page.svelte` (remove the "Trip Mode" button and `tripActive`)
- Modify: `src/routes/(app)/trips/[slug]/ideas/+page.server.ts` (its `load`)
- Modify: `src/routes/(app)/trips/+page.svelte` (active card href), `src/routes/(app)/+layout.svelte` (`bottomNavRoutes`: add `closeout`)
- Delete: `src/lib/shell/components/ModePill.svelte`
- Test: `tests/e2e/shell-nav.spec.ts` (create)

**Interfaces (produces):**

```ts
export function getNavConfig(
	slug: string,
	stage: TripLifecycle,
	mode: TripViewMode,
	canCloseout: boolean
): NavConfig;
export function getActiveTab(pathname: string, chrome: NavChrome): string;
export function decidingMode(pathname: string, dateActive: boolean): TripViewMode | null;
export function resolveChromeMode(
	pathname: string,
	dateActive: boolean,
	last: TripViewMode | null
): TripViewMode;
export function tripHomeHref(slug: string, active: boolean): string;
// NavTab gains: switchTo?: TripViewMode; action gains 'share-sheet'
```

Tab ids are `home`, `money`, `add`, `more`, `stage` (forming unchanged). `mode` is `'trip'` only when `stage === 'active'`.

| stage / mode     | home                        | money href  | stage tab (label → href, icon)                                                 |
| ---------------- | --------------------------- | ----------- | ------------------------------------------------------------------------------ |
| planning         | Itinerary → `/trips/{slug}` | `/expenses` | Ideas → `/ideas`, `sun`                                                        |
| active, planning | Itinerary                   | `/expenses` | Trip → `/now`, `navigate`, `switchTo: 'trip'`                                  |
| active, trip     | Now → `/now`, `navigate`    | `/money`    | Plan → `/trips/{slug}`, `calendar`, `switchTo: 'planning'`                     |
| wrap-up          | Itinerary                   | `/expenses` | Closeout → `/closeout`, `check`; if `!canCloseout`: Docs → `/documents`, `doc` |
| closed           | Itinerary                   | `/expenses` | Share → `action: 'share-sheet'`, `share`                                       |

`canCloseout` = role is not `viewer` (closeout redirects viewers). **[OPEN: Scott. Docs for a viewer in wrap-up is Claude's pick.]**

The Share tab is not oversized: `BottomNav` and `SideRail` render it as a labelled button with no active state, and `AppShell` mounts `ShareSheet` on `'share-sheet'`.

- [ ] **Step 1: Unit tests** in `nav-tabs.test.ts`, replacing the old tab-set cases:
  - one `it.each` row per table line: ids are `['home','money','add','more','stage']`, `tabs[2].id === 'add'`, and label/href match;
  - forming still gives `['ideas','members','goals','more']`;
  - `getActiveTab`: `/members`, `/documents`, `/more`, `/inbox`, `/settings` → `more` (both chromes); `/lists` → `home` in planning; `/closeout` → `stage`; `/items/x` in trip → `''`; `/money-units` in planning → `money`;
  - `resolveChromeMode`: inactive → planning; `/now`, `/today/upcoming`, `/money` → trip; Overview, `/days/d`, `/expenses`, `/phases/p` → planning; `/items/x`, `/documents`, `/more`, `/members`, `/inbox`, `/lists` return `last`, and `trip` when `last` is null;
  - `tripHomeHref('a', true) === '/trips/a/now'`, `('a', false) === '/trips/a'`.
- [ ] **Step 2: E2E** `shell-nav.spec.ts`, 375px, own active trip, `networkidle` before clicks:
  - tapping the active trip on `/trips` lands on `/now`;
  - "Plan" goes to the Overview, "Trip" returns to `/now`, and `history.length` is unchanged by the round trip;
  - from `/now`: More → `page.locator('nav.safe-bottom').getByRole('link', {name: 'Now'})` still visible;
  - no button named "To Trip Mode" / "To Planning Mode" and no link "Trip Mode";
  - planning-stage trip: "Ideas" opens the Swipe-Quiz; closing it returns to the Overview.
  - closed, published trip: a **viewer** taps "Share" and sees the `/archive/` link without the URL changing; closed, unpublished: no link, "An organizer can publish it.", and no publish button for anyone in the sheet.
- [ ] **Step 3:** Run both; expect FAIL.
- [ ] **Step 4: Implement.**
  - `AppShell`: `let lastMode = $state<TripViewMode | null>(null)`, set in `afterNavigate` from `decidingMode(...)` when non-null. It replaces `userOverride`, `toggleMode` and the pill: the mode switch is now an ordinary link, and "the mode you came from" is the last deciding page. A cold start has no memory, so the date picks.
  - The Stage Slot switch anchors carry `data-sveltekit-replacestate` (#296), in `BottomNav` and `SideRail`. `SideRail` drops its own toggle and `active`/`onToggleMode` props.
  - `BottomNav`: the + uses `bg-clay` or `bg-moss` by `config.accent`; five `flex-1` slots keep it centred.
  - `/ideas` `load` (action unchanged) redirects to the Swipe-Quiz of `firstVotablePhase(...)`, else of the first phase, with `withOrigin(href, '/trips/{slug}')`; viewers, and trips with no phase, go to `/phases`. (Scott, 2026-12-29: no new page.)
  - Trips list: active cards use `tripHomeHref`. Join, invite and claim redirects stay on the Overview (the welcome card lives there).
- [ ] **Step 5: Fix old specs.** `grep -rnE "To Trip Mode|To Planning Mode|'Docs'|'Members'|Trip Mode'|toHaveCount\(4\)" tests/`. Known: `item-role-gating.spec.ts:437,443` (use the "Plan" tab), `trip-mode-views.spec.ts:60-90` (five slots, no Docs), `forming-lifecycle.spec.ts:91`. Also find specs that click an active trip on `/trips` and expect the Overview.
- [ ] **Step 6:** `pnpm check && pnpm test:unit --run && pnpm test:e2e:clean` → 0 errors, all pass, no new skips. Commit `feat(#584): one bottom nav for both modes, with a Stage Slot`.

### Task 3: The + replaces the floating button

The FABs open three different things today (idea/plan sheet, document upload, expense form), so the + sheet must offer all three or planners lose idea capture.

**Files:**

- Create: `src/lib/shell/capture-defaults.ts`, `.test.ts`; `tests/e2e/helpers/add.ts`
- Modify: `src/lib/trip-mode/components/AddSheet.svelte`, `AppShell.svelte`
- Modify (remove `<FAB>` and its now-unused sheet state): `days/[dayId]/+page.svelte`, `phases/[phaseId]/+page.svelte`, `documents/+page.svelte`, `expenses/+page.svelte`, and `+page.svelte` (Overview: keep the FAB **only when forming**, which has no +; keep the sheet there, its "Add an idea" link uses it)

**Interfaces:**

- Produces: `captureDefaults(dayId: string | undefined, phaseId: string | undefined, days: Day[]): { dayId: string; phaseId: string }` (`''` when unknown; a day gives its first phase).
- `AddSheet` props become `{ open, slug, mode, stage, todayDayId, onIdea }`.
- `openAdd(page: Page, row: string): Promise<void>` taps the nav "Add" button, then the row.

Rows: **trip mode** as today (Add item to today, Add expense, Add document, Add memory). **Planning mode**: "Add idea or plan" (calls `onIdea`, which opens `IdeaCaptureSheet` in `AppShell` with `captureDefaults(page.params.dayId, page.params.phaseId, days)`), "Add expense", "Add document". Closed trips omit the idea row. Icon tint follows the mode (the sheet renders outside `.shell`, so it cannot inherit `--color-accent`).

- [ ] **Step 1:** Unit tests for `captureDefaults`: day → that day and its first phase; phase page → that phase; neither → both `''`.
- [ ] **Step 2:** E2E in `shell-nav.spec.ts`:
  - planning, on a Day page: + → "Add idea or plan" → the sheet's phase is that day's phase; one `page.goBack()` closes it and stays on the day; a second `goBack()` leaves the day;
  - planning, already on `/expenses`: + → "Add expense" opens the form, and one `goBack()` after closing leaves `/expenses`;
  - trip mode: + → "Add item to today" visible;
  - no `[aria-label="Add expense"]`, `"Add document"` or `"Add idea or plan"` floating button on those pages.
- [ ] **Step 3:** Implement. `goto(..., { replaceState: true })` when already on the target path.
- [ ] **Step 4:** Move specs onto `openAdd`: `grep -rnE "Add idea or plan|Add expense|Add document|fab" tests/`. Known: `sheet-gestures.spec.ts:105,374,591`, `edge-strip.spec.ts:81`, `expense-currency.spec.ts:80`, `expense-sheet-stays-closed.spec.ts:165`, `contribution-capture.spec.ts`. Change only how the sheet is opened; keep every assertion.
- [ ] **Step 5:** `pnpm check && pnpm test:e2e:clean` → pass. Commit `feat(#584): the nav + replaces the floating button`.

### Task 4: More holds Docs, Members and Lists

**Files:**

- Modify: `more/+page.svelte` (Members, Documents and Lists need no change: `NavBar` back already follows `?from=`)
- Test: `tests/e2e/shell-nav.spec.ts` (create it here if Task 2 has not)

- [ ] **Step 1:** E2E: from More, each of Docs, Members, Lists opens, and its Back returns to More. In wrap-up More has no Closeout row.
- [ ] **Step 2:** Add three rows at the top of More, same `Card` row markup, hrefs wrapped in `withOrigin(href, page.url.pathname)`. Lists stays an Overview sub-tab. Remove the Closeout row (the Stage Slot is its door; a closed trip re-rates from the record). Grouping is #582.
- [ ] **Step 3:** `grep -rn "Closeout" tests/e2e` and fix any spec that reaches it through More (check `m5-closure.spec.ts:29`).
- [ ] **Step 4:** `pnpm test:e2e:clean` → pass. Commit `feat(#584): Docs, Members and Lists under More`.

### Task 5: Account actions leave the trips list, then PR A

**Files:**

- Modify: `src/routes/(app)/trips/+page.svelte`, `src/routes/(app)/account/+page.svelte`, `CONTEXT.md` (Stage Slot: drop "(not built)" and the pill sentence)

- [ ] **Step 1:** E2E: `/trips` has no "Sign out" button and no link matching `/import/i` (populated and empty states); `/account` has "Import from JSON" → `/trips/import` and a "Sign out" button that lands on `/login`.
- [ ] **Step 2:** Move both (the logout form keeps `onsubmit={() => clearOfflineCaches()}`); delete the bottom Import link and the empty-state one. The avatar and "New trip" button stay.
- [ ] **Step 3:** `grep -rnE "Sign out|import from JSON|Import from JSON|/logout" tests scripts` and fix.
- [ ] **Step 4:** `pnpm check && pnpm lint && pnpm test:unit --run && pnpm test:e2e:clean` → pass.
- [ ] **Step 5:** `pnpm verify:visual` at `--widths 375,457,669,951` for `/trips`, `/trips/{slug}`, `/trips/{slug}/more`, `/account`, and with `VISUAL_SEED='{"now":"hero"}'` `/trips/{slug}/now`, `/money`. Add `--viewport` so the bottom nav sits where a phone shows it.
- [ ] **Step 6:** `svw:requesting-code-review`, then **Scott sweeps the screenshots before merge**. PR into `release/4.0`.

---

## PR B: header

### Task 6: Date strip

**Files:**

- Create: `src/lib/shell/date-strip.ts`, `.test.ts`; `src/lib/shell/components/DateStrip.svelte`
- Delete: `src/lib/shell/components/DayNav.svelte`
- Modify: `days/[dayId]/+page.svelte`, `src/routes/layout.css:221` (comment names DayNav)
- Test: `back-chevron.spec.ts`, `multi-day.spec.ts`, `edge-strip.spec.ts`, `shell-nav.spec.ts`

**Interfaces:**

```ts
export interface DayChip {
	id: string;
	weekday: string;
	dayNum: string;
	label: string;
	selected: boolean;
	today: boolean;
	phaseBreak: boolean;
}
export function buildDateStrip(
	days: Day[],
	phases: Phase[],
	currentDayId: string,
	today: string
): DayChip[];
```

`label` = "Fri, Nov 13"; `today` is `tripToday(tripTz(trip))`; `phaseBreak` is true when `primaryPhaseForDay` differs from the previous day's (never on the first).

- [ ] **Step 1:** Unit tests: one selected chip; today matched on the calendar date; `phaseBreak` only at a change; a single day works; a day with no phase does not throw.
- [ ] **Step 2:** Build `DateStrip`: a `<nav aria-label="Days">` with `data-date-strip`, horizontal scroll, right margin `var(--edge-right)`. Each chip is a link ≥44px (no `?from=`, #361), `aria-label={label}`, `aria-current="date"` when selected. Selected filled with the accent; today's number `text-clay` (on a selected today keep a clay mark that reads against the fill); hairline before a `phaseBreak`. On load and on day change set the strip's `scrollLeft` to centre the selected chip (not `scrollIntoView`, which also scrolls the page).
- [ ] **Step 3:** Specs: replace the `Next day:` / `Previous day:` locators with chips inside `nav[aria-label="Days"]` (the neighbour of `[aria-current="date"]`), keeping the no-`from=` and history assertions. In `edge-strip.spec.ts` only, skip elements inside `[data-date-strip]` that are clipped by the strip's own box, and assert the strip's right edge is within the limit. In `shell-nav.spec.ts`: a chip navigates; on a 30-day trip's last day the selected chip is inside the viewport.
- [ ] **Step 4:** `pnpm check && pnpm test:e2e:clean` → pass. Commit `feat(#584): a date strip replaces the day pager`.

### Task 7: Large titles, built once

**Files:**

- Create: `src/lib/shell/large-title.svelte.ts` (context), `src/lib/shell/components/LargeTitle.svelte`
- Modify: `AppShell.svelte` (provide), `NavBar.svelte`, `LevelHeader.svelte`, `Hero.svelte`
- Modify: Overview, `days/[dayId]`, `items/[itemId]`, `phases/[phaseId]`, `now`, `today/upcoming` `+page.svelte`; `SubTabs.svelte` (`data-subtabs`)
- Test: `shell-nav.spec.ts`

**Interfaces (produces):**

- `NavBar` new props: `collapses?: boolean`, `context?: string`. With `collapses`, `title` is the short title, shown only after the large one scrolls away; before that the middle shows `context` (linked to `/trips`), or nothing. Without it, `NavBar` is unchanged.
- `<LargeTitle title="…" />` renders the page's one `<h1>` in Fraunces and reports whether it is above the bar (IntersectionObserver, top margin = header bottom, plus `[data-subtabs]` height when present).
- `LevelHeader` and `Hero` gain `largeTitle?: boolean` to render their title through `LargeTitle`.

While `collapses`, the bar title is not a heading and is `aria-hidden` when hidden; the server render is the at-rest state. `routeAnnouncement` in `src/routes/+layout.svelte` keeps reading the first `h1`.

| Page                                   | Large                     | Bar after scroll | Bar at rest |
| -------------------------------------- | ------------------------- | ---------------- | ----------- |
| Overview (planning/active branch only) | trip title                | trip title       | empty       |
| Day                                    | "Friday, Nov 13"          | "Fri, Nov 13"    | trip name   |
| Item                                   | item title                | item title       | trip name   |
| Phase Detail                           | phase name                | phase name       | trip name   |
| Now, Next 3 days                       | "Now", above the sub-tabs | "Now"            | trip name   |

Forming, wrap-up and closed Overviews keep today's bar. Money is unchanged (its title is already said once). Phase Detail and Now are beyond the record's "Overview, Day and Item": Phase Detail says its name twice today, and #589 places weather under a large "Now". Next 3 days follows Now.

- [ ] **Step 1: E2E** at 457×657:
  - each table row: at rest one `h1` with the large text; after `scrollIntoView` of the last content, the bar shows the short text;
  - Item: the `h1` is the item's name, not the trip's;
  - reload while scrolled keeps the bar title visible;
  - **Day, the success criterion:** on a day with no spanning items, the first timeline card's `boundingBox().y < 328`.
- [ ] **Step 2:** Run; FAIL. **Step 3:** Implement. The Day `LevelHeader` keeps the Phase chips under the title; drop `subtitle` on the converted pages.
- [ ] **Step 4:** `grep -rn "level: 1\|heading\b\|'h1'\|locator('h" tests/e2e` and fix. `pnpm check && pnpm test:e2e:clean` (includes `a11y.spec.ts`) → pass. Commit `feat(#584): large titles that collapse into the bar`.

### Task 8: Section labels in the mode colour, then PR B

**Files:** `src/lib/ui/SectionH.svelte`

- [ ] **Step 1:** E2E: a `SectionH` heading on `/now` and on a Day page have different computed colours.
- [ ] **Step 2:** `text-moss` → `text-[var(--color-accent)]` (`layout.css` already defines it at root). Nothing else: size, tracking and hairline are #581. The AA contrast of clay at 11px is checked by `a11y.spec.ts`; if it fails, stop and report rather than editing the spec.
- [ ] **Step 3:** `pnpm check && pnpm lint && pnpm test:unit --run && pnpm test:e2e:clean` → pass, no new skips or retries.
- [ ] **Step 4:** `pnpm verify:visual` at `--widths 375,457,669,951 --viewport` for `/trips`, `/trips/{slug}`, `/trips/{slug}/days/{day1}`, `/trips/{slug}/items/{item1}`, `/trips/{slug}/now`, `/trips/{slug}/money` (`VISUAL_SEED='{"now":"hero"}'`), plus a `--click 'scroll:…'` shot of Day and Item to show the collapsed bar.
- [ ] **Step 5:** `svw:requesting-code-review` over PR A + B together, **Scott sweeps before merge**, PR into `release/4.0`. #584 stays open until v4.0 ships.

## Story coverage

| Stories           | Task |
| ----------------- | ---- |
| 1, 2, 3, 4, 5, 7  | 2    |
| 6 (closed: Share) | 1, 2 |
| 8                 | 2, 3 |
| 9                 | 4    |
| 10, 11, 12        | 6    |
| 13, 14, 15        | 7    |
| 16                | 5    |
| 17                | 8    |
