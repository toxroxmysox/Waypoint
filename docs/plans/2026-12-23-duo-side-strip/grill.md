# iPhone Duo side strip: grill record

Source: https://github.com/toxroxmysox/Waypoint/issues/553 · Date: 2026-12-23

Order: slice 1 ships on its own, before #585. Slice 2 builds on #585's grid. The + joins the tabs with #584.

## Problem Statement

On the iPhone Duo, the camera, clock and battery sit in a column down the right side. Opened from the home screen, Waypoint draws under that column, so the notification bell, Edit, the ⋯ menu and some "Add" buttons are covered. The folded screen is also short, and the bottom tabs use up height it doesn't have.

## Intent & Success Criteria

First get Waypoint to "a good big phone" on the Duo. Improvements that use the unfolded screen come later.

- Nothing tappable sits under the status column, folded or unfolded sideways.
- After slice 2, the tabs sit in the strip under the column, and pages get the bottom bar's height back.
- Every other phone, and Safari on the Duo, looks the same as today.

## Measurements

Scott's Duo, 2026-12-23, home-screen app unless noted, Safari page zoom 100%. The test page used Waypoint's viewport, status-bar and manifest display settings.

| Pose                   | Page (CSS px) | Right inset                        | Bottom inset |
| ---------------------- | ------------- | ---------------------------------- | ------------ |
| Folded upright         | 461×678       | 84                                 | 34           |
| Unfolded sideways      | 951×669       | 84                                 | 34           |
| Folded upright, Safari | 377×580       | 0 (the column is outside the page) | 0            |

- Buttons drawn in the strip received taps (5 of 5, folded).
- The column ends about 250px from the top with a Live Activity showing.
- Right after opening, the page briefly reports 377 wide with no inset, then 461 with 84. Layout must follow the inset live, never a value read once.
- Safari's page zoom changes the page size of the home-screen app too (85% gave about 543 wide).
- **Not measured:** unfolded upright, folded sideways.

## User Stories

1. As a member on a folded Duo, I want every button clear of the clock column, so that I can tap it.
2. As a member with the Duo unfolded sideways, I want the same.
3. As a member on a Duo, I want sheets, the save bar, the document viewer and the add button clear of the column too.
4. As a member on a Duo, I want the tabs in the strip below the column, so that the empty space is used and pages are taller.
5. As a member folding or unfolding mid-task, I want the tabs in the same place in both poses.
6. As a member typing, I want the tabs to hide, as they do today.
7. As a member on any other phone, or in Safari on the Duo, I want the bottom tabs, as today.

## Decisions

**Slice 1: keep the strip clear (this change)**

- The page keeps a right margin equal to the inset iOS reports. Elements pinned to the screen's right edge add the same amount.
- The bottom tabs stay at the bottom and keep the full width, because the column ends well above them.
- No device detection. The inset is 0 wherever there is no column.

**Slice 2: tabs in the strip (after #585)**

- **The tabs move into the strip in both poses,** icons only, stacked from the bottom. Each keeps its name for screen readers.
- **Unfolded sideways uses the strip instead of the left rail.** This changes #585's "≥820 uses the side rail" for this device only: a left rail plus an empty strip would give up space on both sides. Desktop keeps the left rail.
- **The bottom bar is not shown when the tabs are in the strip,** and pages take back its height.
- **The top bar stays where it is:** the bell, Edit and ⋯ sit just left of the strip. They change from page to page, and the strip has room for five items.
- **The + is one of the five tabs once #584 lands.** Until then the floating button stays, clear of the strip.
- **The tabs' content is #584's** (home · Money · + · More · Stage Slot). Only their position changes here.
- **Why the strip:** Apple moves tab bars and toolbars there on this display, below the camera ([Designing for iPhone Duo](https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo)).

**Rejected**

- Wrapping content around the column as it scrolls: no app was found doing it, and cards would resize while being read.
- Leaving the strip empty for good: it wastes 84px of a small screen.

## Testing Decisions

- **E2E is the seam.** Chromium can emulate the inset, so a spec opens the main pages at 461×678 and 951×669 with an 84px right inset and fails if any control reaches into the strip, sheets included.
- Slice 2 changes that spec: the tabs must be inside the strip and below the column, and there is no bottom bar.
- Chromium does not draw the real column. Scott checks on the phone before each slice is called done.

## Out of Scope

- Two-pane layouts for the unfolded screen. #553 stays open for them.
- The left edge, and other phones held sideways.
- Calendar feed (#588), tabled by Scott on 2026-12-23: nobody is asking for it.

## Assumptions & Open Questions

- [OPEN] How slice 2 tells the Duo's strip from the notch margin of another phone held sideways, which also reports a right inset. The plan settles this.
- [OPEN] Unfolded upright: measure it before slice 2. Until then it keeps the phone layout from #585.
- Assumption: a longer Live Activity does not push the column past about 324px from the top, where the first of five tabs starts.
