# Remove the approval queue: grill record

Source: [#608](https://github.com/toxroxmysox/Waypoint/issues/608) · Date: 2026-12-23 · ADR: [0029](../../adr/0029-travelers-add-items-directly.md)

## Problem Statement

An organizer can turn off "Auto-approve" and review each thing a traveler adds. Nobody does (Scott, 2026-12-23). The queue still costs an inbox, ghost cards, a second vote table with vote copying, two copies of the item builder, and a special case in every AI connector write.

## Intent & Success Criteria

Trust the people you invited: what a traveler adds is on the trip. The app gets simpler and nobody notices anything missing.

- A traveler's item appears immediately, in the app and through the connector.
- No screen, setting, notice or connector message mentions approving, reviewing or rejecting.
- Comments work exactly as before.
- Nothing waiting at the switch is lost.
- Viewers still can't add anything.

## User Stories

1. As a traveler, I want an idea I add to appear in Ideas immediately, so that the group can vote on it.
2. As a traveler, I want an item I add with a day to go on the plan, as it does today with auto-approve on.
3. As a traveler, I want to keep editing the items I added, as today.
4. As a traveler using the AI connector, I want what I add saved directly, and undo to remove it.
5. As a member who suggested something still waiting, I want it to become an item credited to me, with its votes.
6. As an organizer, I want the Inbox, its link on More, and the auto-approve setting gone, so that there is less to look at.
7. As any member, I want to comment and be notified of comments as today.
8. As a viewer, I want to comment but not add items or vote, as today.
9. As an organizer with an old export, I want it to import, with the retired setting ignored.
10. As an organizer cloning a trip, I want it to work without that setting.
11. As someone who opens an old Inbox link or notice, I want to land on the trip, not an error.

## Decisions

- **Travelers add items the same way organizers do.** One way to create an item, credited to whoever added it. Viewers are refused by the database. The separate suggest, review, edit and list routes go away.
- **A day puts it on the plan; no day makes it an idea.** Holding a traveler's dated item back would be a gate they can step around, because they can edit their own item. The glossary's "always unplanned" was wrong.
- **The rest of the traveler's role is unchanged:** they still can't edit or delete other people's items beyond today's exceptions.
- **Waiting suggestions become items** in the migration: credited to the author, votes copied, day and phase kept if they still exist, otherwise an idea in the first phase.
- **Old approved and rejected suggestions stay in the database** with no screen. Comments share that table, and deleting can't be undone.
- **The suggestion vote table is removed** after waiting votes are copied.
- **The auto-approve setting is removed** from the trip, the settings page, the connector, export and clone. Import ignores it.
- **No notice to organizers for new items,** as today with auto-approve on.
- **Holding someone back** now means making them a viewer.
- **Past AI changes** that were sent as suggestions must not break undo: undoing one whose suggestion became an item says plainly that it can't be undone, or removes that item.
- **Words:** "Suggestion", "Ghost Card" and "Auto-approve" are retired. A traveler adds an item or an idea. "Comment" stands on its own. The database table keeps its name.

## Testing Decisions

- **PB harnesses:** a traveler creates an item and is recorded as its creator; can't credit it to someone else; a viewer and a non-member are refused; comments are unchanged. Rework `backend/test-suggestions.mjs` and `backend/test-rules.mjs`.
- **Migration, on a fresh PB seeded with old data:** waiting suggestions with and without a day, with votes, and with a deleted day or phase. Approved and rejected rows and comments are untouched. Running it on a database with no suggestions does nothing.
- **Playwright:** a traveler adds an idea and a dated item and both show. Rework the four `contribution-*` specs, `m2-collab`, `goal-plan-this` and the two connector specs; delete cases that only test review.
- **Portability tests:** an old export that has the setting still imports.
- **Text search:** no user-facing "approve", "review", "suggestion" or "inbox" is left for this flow.
- **Visual:** More, Settings, Phase Detail and Ideas at 375.

## Out of Scope

- Changing roles, or what travelers may do to others' items.
- Renaming the database table or changing how comments are stored.
- Notices for new ideas.
- Per-person trust settings.

## Assumptions & Open Questions

- Scott says nobody has auto-approve off. Before the deploy, count read-only on production: trips with it off, waiting suggestions, and suggestion votes. The migration touches live data, so Scott sees those counts first.
- Assumed: an old Inbox link redirects to the trip's Ideas page.
- Assumed: removing the database fields and vote table can ship in the same release, because the predeploy backup covers a rollback. The plan checks that rolling back only the source is still safe; if not, the drop waits one release.
