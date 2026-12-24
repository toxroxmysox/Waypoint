# ADR-0030: Releases are rehearsed, reversible, and go live only on Scott's word

**Status:** Accepted (Scott, 2026-12-23)
**Date:** 2026-12-23
**Deciders:** Scott
**Context:** #610; grill record `docs/plans/2026-12-23-deploy-script/grill.md`.

## Decision

Claude prepares a release unattended, including a rehearsal on a copy of the live data, and fixes what fails. It then holds. Only Scott saying "deploy" in chat makes it public, and only for the version he was shown.

A release is offered only if the **previous version still runs on the data the new one leaves behind**. A change that breaks this, such as removing a table or field the old code reads, is split: first a release that stops using it, then a later one that removes it.

## Why

- Going back must be safe without restoring the database, because a restore loses whatever people saved since the backup.
- The rehearsal finds a bad database change on a copy, while there is time to fix it.
- Scott wants to be the gateway to the public, not the person doing the steps.

## Considered and rejected

- **Scott runs a command and types the version.** A stronger gate, but he doesn't want a terminal step.
- **Decide case by case whether to go back when the database changed.** It asks Scott to judge a technical question in the middle of a failure.
- **Fail a live release on any lost row.** Someone deleting an idea mid-deploy would undo a good release.

## Consequences

- Removing a table or field takes two releases. #608 is the first case.
- The "only on Scott's word" gate is a rule, backed by the app's permission checks. The script can't enforce it alone.
- Preparing takes longer, and needs space on the server for a build and a copy of the data.
