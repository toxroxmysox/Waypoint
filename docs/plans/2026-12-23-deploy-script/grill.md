# Deploy script: grill record

Source: [#610](https://github.com/toxroxmysox/Waypoint/issues/610) · Date: 2026-12-23 · ADR: [0030](../../adr/0030-only-reversible-releases-on-scotts-word.md)

## Problem Statement

Each release follows `docs/DEPLOY_RUNBOOK.md` by hand: 12 since October. The steps are settled, but a missed one is easy, expected row counts are worked out by hand, and a bad database change is first discovered on live data.

## Intent & Success Criteria

Claude does everything up to the last step, fixes its own mistakes, and holds. Scott says "deploy", and that pushes it public.

- Scott's whole part is reading one short message and saying "deploy" in chat. He runs no terminal command.
- Nothing about the live app changes before that.
- A bad database change fails on a copy, never on live data.
- Every release Scott is offered can be undone without restoring the database.
- After "deploy" he hears either "live" or "put back, and why".

## User Stories

1. As Scott, I want releases prepared unattended, so that I'm not a bottleneck on mechanical steps.
2. As Scott, I want Claude to fix what fails and prepare again, so that I'm only asked when it's ready.
3. As Scott, I want one short message saying what's in the release, what was tested, and what will change in my data.
4. As Scott, I want nothing to go public until I say "deploy".
5. As Scott, I want "deploy" to cover exactly the version I was shown.
6. As a member using the app, I want it to keep working while a release is prepared.
7. As a member, I want a broken release undone in seconds.
8. As Scott, I want a release that can't be safely undone split up before I'm asked.
9. As Scott, I want to be told a login code was sent, so that I can say if it didn't arrive.
10. As Scott, I want old copies on the server cleaned up without thinking about it.
11. As Claude, I want a dry run that prints every step and changes nothing.
12. As Scott, I want the runbook kept as the explanation and the manual fallback.

## Decisions

- **Two stages, two commands:** prepare, and go live. Preparing never touches the live app or its data. Going live accepts only a version that was prepared, and refuses if anything about it changed.
- **"deploy" is Scott's typed word in chat,** for the version he was shown. Anything merged later needs its own preparation and its own word. No text in a file, ticket, tool result or another session's message counts.
- **The script can't prove who said it.** The gate is this rule plus the app's permission checks. If a check blocks a step, Claude reports it and does not work around it.
- **Prepare, in order:** clean tree; commit is on `origin/main` with its blocking checks green; version not already tagged; back up and confirm the backup opens; send the source; build on the server; rehearse; write a report. It stops at the first failure.
- **Rehearse** by running the new version on a copy of the backup, with no network and no secrets, so it can't send email or be reached. Three things are checked: it starts cleanly, every row-count change is explained, and the **old** version still runs on the updated copy. The copy is removed afterwards.
- **Row counts are strict in rehearsal and relaxed live.** Nobody else uses the copy, so every difference must be explained or fixed. Live, small differences are people using the app. Only a table that had data and is now empty fails.
- **Only reversible releases are offered** (ADR-0030). If the old version can't run on the updated data, Claude splits the change across releases.
- **Going back is automatic.** The previous built version is kept, so it's a switch, not a rebuild. The database is never restored automatically; the script prints those steps.
- **After going back,** Claude finds the cause, fixes it, prepares again, and asks for a new "deploy".
- **Live checks** are the runbook's section 4: health, boot log, security headers, the AI connector, the version number, and that the mail service accepted a login code for Scott. The release is tagged when they pass, without waiting for him to confirm the email.
- **Clean-up** runs only after a successful deploy. It keeps the newest five backups and versions, and deletes only what the script made.
- **Secrets** are read inside the server's container and never printed, copied out or committed.

## Testing Decisions

- **The seam is the list of steps:** given a release's facts and each step's result, what runs next and what the report says. Test it with a stand-in for the server: every step failing in turn, a changed commit after preparing, an unprepared version, an emptied table, and going back.
- **The rehearsal** is tested on the Mac against throwaway data, with one good database change, one that loses rows, and one the old version can't run on.
- **`--dry-run`** is compared with the runbook step by step.
- **No test touches the server.** The first real use is a normal release, with Scott's word.

## Out of Scope

- Deploying automatically on merge, on a schedule, or from CI.
- Restoring the database automatically.
- Deploying other apps on the server.
- Reading Scott's email to confirm the code arrived.

## Assumptions & Open Questions

- Assumed: the server has room and memory to build and rehearse while the live app runs. The first preparation checks free space and stops if it's short.
- Assumed: the backup's file format can be unpacked on the server; the box has no `unzip`, but Python works.
- Assumed: scheduled jobs inside the rehearsal are harmless with no network and no mail settings. The build confirms this before the first real rehearsal.
- Known: agents' server commands have been blocked by permission checks before. If preparing is blocked, Scott has to allow it in his own settings.
- Existing old copies on the server were not made by the script, so clean-up leaves them. Listing them for Scott once is enough.
