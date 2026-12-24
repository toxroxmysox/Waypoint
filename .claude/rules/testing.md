---
paths:
  - 'tests/**'
  - 'scripts/**'
  - 'playwright.config.ts'
  - 'backend/test-*.mjs'
  - 'backend/pb_hooks/dev-auth.pb.js'
  - 'src/**/*.test.ts'
---

# Tests and local data

## Real data and real email

- `E2E_TEST_EMAILS` holds test addresses only: `clean:dev-trips` deletes every trip a listed account owns.
- `POST /api/digest/run` without `dry_run` can send real email, even from a dev PB (test PBs load `.env.local`).

## What to test

Vitest for algorithmic logic, Playwright for critical paths. No tests for trivial CRUD.

## E2E targets

- `pnpm test:e2e:clean` (preferred): disposable PB on :8097, thrown away after.
- `pnpm test:e2e`: the shared dev PB on :8090; leaves throwaway trips behind.
- `E2E_SLOT=N`, one per worktree: offsets every verifier's ports and data dirs (PB :8097+N, preview :4173+N, `verify:visual` :5199+N). Default 0. Specs read `BASE` from `tests/e2e/e2e-env.ts`; never hardcode a port.
- `pnpm clean:dev-trips`: purges test trips from :8090 (`--dry-run` first). Needs a :8090 superuser in `PB_ADMIN_EMAIL`/`PB_ADMIN_PASSWORD`.

## E2E

- One suite run per worktree: `E2E_SLOT` separates ports and PB data, not the build output.
- Limit every locator to visible elements (`.filter({ visible: true })`), "not there" assertions included: pages render twice.
- `.count()` does not wait, so a `test.skip` based on it can skip and look like a pass.
- The config forces reduced motion: a transition bug needs its own context with `reducedMotion: 'no-preference'`.
- Hunt flakes with `--retries=0`. `--repeat-each` needs `--workers=1`.
- `page.request.post` to a form action needs an `origin` header.
- Item links carry `?from=`: strip the query before using an id taken from an href.
- Fixtures: a unique field needs more than `Date.now()`. rules-fixture users are shared across specs, and its trip is not active.

## Visual checks

- `pnpm verify:visual [route]` screenshots a seeded trip (disposable PB, never :8090) into `.visual/`. Route tokens `{slug}`, `{tripId}`, `{day1}`..`{day6}`; flags `--widths`, `--viewport` (full page is default, and fixed chrome then overlays mid-page), `--out`, `--keep`, `--timeout`; `VISUAL_DEBUG=1` shows PB and vite output. First run: `pnpm exec playwright install chromium`.
- Seed by API, never by driving the UI: pages render twice and a locator can drive the hidden copy.
- The app's Browser pane runs as a hidden tab with no animation frames: confirm animation or teardown bugs in Playwright first.
