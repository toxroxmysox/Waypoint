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

## E2E

- One suite run per worktree: `E2E_SLOT` separates ports and PB data, not the build output.
- The side and context rails are CSS-hidden on narrow screens but stay in the DOM ("Add", phase names, ideas): filter a locator to visible when it can match them.
- `.count()` does not wait, so a `test.skip` based on it can skip and look like a pass.
- The config forces reduced motion: a transition bug needs its own context with `reducedMotion: 'no-preference'`.
- Hunt flakes with `--retries=0`. `--repeat-each` needs `--workers=1`.
- `page.request.post` to a form action needs an `origin` header.
- Item links carry `?from=`: strip the query before using an id taken from an href.
- Fixtures: a unique field needs more than `Date.now()`. rules-fixture users are shared across specs, and its trip is not active.

## Visual checks

- The app's Browser pane runs as a hidden tab with no animation frames: confirm animation or teardown bugs in Playwright first.
