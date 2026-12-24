# Phase layout: grill record

Source: [#541](https://github.com/toxroxmysox/Waypoint/issues/541), [#616](https://github.com/toxroxmysox/Waypoint/issues/616) · Date: 2026-12-23 · ADR: [0021](../../adr/0021-phases-tile-the-trip.md) (amended)

## Problem Statement

One rule decides how phases divide a trip and which days belong to which phase. It is written out separately in every place that changes phases, and the places treat your things differently. Deleting a phase moves its planned items, refuses if it holds ideas, and appears to delete its checklists. Changing the trip's dates moves all three.

## Intent & Success Criteria

The rule is written once for the database, so a fix lands everywhere, and a phase going away never loses anything.

- Deleting a phase, by any route, moves its items, ideas and checklists to the adjacent phase.
- The confirmation says what will move and where.
- The database has one copy of the layout rule, used by phase edits, trip date changes and picking a scenario.
- If the database copy and the app copy ever disagree, the build fails.
- Existing trips do not change.

## User Stories

1. As an organizer, I want a deleted phase's checklists to move to the adjacent phase, so that no tasks are lost.
2. As an organizer, I want its ideas to move too, so that I'm not sent away to move them by hand.
3. As an organizer, I want the confirmation to say what moves and where, so that I can stop if that's wrong.
4. As an organizer, I want planned items to keep their day and take the adjacent phase, as today.
5. As an organizer, I want deleting the only phase still refused, so that a trip always has a phase.
6. As a member using the AI connector, I want undoing an added phase to move what's in it, so that an undo loses nothing.
7. As an organizer changing trip dates, I want the same result as today.
8. As an organizer picking a scenario, I want the same phases and days as today.
9. As a member previewing an AI date change, I want the preview to match what happens.
10. As a maintainer, I want the rule unit-tested directly, so that a layout bug is caught without a running database.

## Decisions

- **Adjacent phase** means the previous phase by start day, or the next one when the first phase is deleted. This is ADR-0021's merge rule.
- **The database moves the contents,** not the app, in the same operation as the delete. If any part fails, nothing changes. The app's own item-moving step goes away.
- **The "move ideas first" block (#196) is removed.** Its purpose was to stop ideas losing their phase, and moving them does that. The last-phase block stays.
- **Deleting a whole trip is unaffected:** it still removes everything, with no re-homing.
- **One shared database module** covers layout, validation messages, which phases merge when dates change, and sorting days into phases. Every database copy uses it: phase create, move and delete, trip date change, first dating, trip creation, and scenario pick.
- **It works on plain values, never database records,** because the database's script engine and Node treat records differently.
- **Two copies stay, by choice:** the database module, and the app's module, which the browser needs for the phase editor and the AI preview uses. Both run one shared list of test cases.
- **"Does this change move dates"** is written once for the AI preview, commit and undo.
- **No migration.** Trips are not re-laid-out in bulk.
- **Order:** #616 first as its own small PR, then the module with no behaviour change, then ideas moving and the new confirmation.

## Testing Decisions

- **Vitest, shared cases** run against both modules: create, move, delete first, middle and last, dates shrinking and growing at both ends, a shared travel day, one-phase trips. The digest module is the precedent for loading a hook file in Vitest.
- **PB harness** (`backend/test-tiling.mjs`) stays the acceptance net on a fresh PB. It must pass unchanged after the module lands, then gains delete cases for checklists, ideas and planned items, over REST.
- **Playwright:** `phase-delete-block.spec.ts` asserts the old block. Rewrite it for the new behaviour, including the confirmation text. Keep the existing AI cascade case.
- **Scenario pick and trip creation:** the existing suites pass unchanged.
- **Visual:** the delete confirmation at 375.

## Out of Scope

- Changing how phases tile, or how a travel day works.
- Choosing which phase the contents move to.
- Undo for a deleted phase.
- Combining the database and app copies into one file.

## Assumptions & Open Questions

- Verified 2026-12-23 on a throwaway PocketBase 0.27.2: `require()` of a shared module works in `onRecordCreateRequest`, `onRecordCreate` and `onRecordAfterCreateSuccess`. Request hooks for update and items already use it.
- Not reproduced yet: the checklist loss (#616). It comes from reading the code. If it does not reproduce, close #616 and carry on with #541.
- After it lands, correct `CLAUDE.md`'s "inline all helpers into callback body": helpers at file level are invisible, but a shared module is fine.
