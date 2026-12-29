# Roadmap and finish line

Agreed with Scott 2026-12-29. Issues live in the GitHub milestones; this file holds the order and the stopping point.

## v3.6: before the design wave

- #603 Expenses in the currency you paid. Goes first so the money pages aren't restyled twice.
- #605 Browser tests block a merge, after 10 green runs in a row on `main`.

## v4.0: the design wave (target 2027-02-17)

The app looks and moves like one finished thing. In build order:

1. #584 Shell and navigation
2. #581 Design rules
3. #582 Card rules
4. #589 Weather on day headers. Needs #584's header. It ships before dark mode, so it creates Account's Display section.

The grill records date from 2026-11-15. Check each against the current code when planning it.

## v4.1: dark mode

#583, after the next live trip. Adds Appearance to the Display section.

## Finish line

1. v4.0 is live by the target date.
2. From then until the next live trip ends, only bug fixes.
3. That trip is run in Waypoint, including expenses and closeout.
4. One trip's public record is published and linked from Scott's site.

After that, a new feature needs a reason from a real trip.

## Not scheduled

- #586 Offline outbox: wait for the live trip to show a need.
- #588 Calendar feed, #590 iOS Shortcut, #591 Recommended places.
