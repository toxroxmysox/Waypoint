# ADR-0029: Travelers add items directly; the approval queue is removed

**Status:** Accepted (Scott, 2026-12-23)
**Date:** 2026-12-23
**Deciders:** Scott
**Supersedes:** ADR-0009
**Context:** #608; grill record `docs/plans/2026-12-23-remove-approval-queue/grill.md`.

## Decision

A traveler's new item is created on the trip immediately, the same way an organizer's is, credited to them. With a day it is planned; without one it is an idea. There is no review step, no setting to add one, and no separate vote table. Viewers still can't add items. Comments are unchanged.

## Why

- Auto-approve is on by default and nobody turned it off. The queue was cost without use.
- It wasn't much of a gate. A traveler can already edit everything about an item they added, including its day.
- It put a branch in every path that creates an item: the app, the database hooks and the AI connector.

## Considered and rejected

- **Keep the queue as an option.** The cost is in having the second path, not in how often it runs.
- **Traveler items always land as ideas.** They could set the day themselves a moment later.
- **Delete old suggestion rows.** Comments share the table, and rejected notes can't be recovered.

## Consequences

- Holding someone's ideas back means making them a viewer.
- ADR-0009's vote copying goes away. Item, goal and scenario votes stay in separate tables (ADR-0004).
- ADR-0025's routing of a traveler's AI additions to suggestions goes away; they are saved as items.
- The `suggestions` table holds comments, plus old suggestion rows that nothing shows.
