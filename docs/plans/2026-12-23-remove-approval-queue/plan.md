# Remove the approval queue: plan

Record: [grill.md](grill.md) · ADR-0029, ADR-0030 · #608.

1. **Database.** items.pb.js lets a traveler create (credited to self, status from the day, never done/considered); superuser may delete items (AI undo). Remove suggestion create/list/review/update routes and the "suggested" notice; keep comments.
2. **Migration 0092.** Waiting suggestions become items (author, votes, codes, day/phase if still on the trip, else first phase); row marked approved with `target_item`. No drops: `suggestion_votes` and `auto_approve_suggestions` stay (ADR-0030).
3. **App.** One create path; no ghost cards, Inbox (redirects to Ideas), More link, setting, export/clone of the setting.
4. **Connector.** Traveler adds are ordinary records; no suggestion reads or votes; undo removes the item; old suggestion changes say they can't be undone.
5. **Tests + words.** Harnesses, specs, CONTEXT/SPEC/RULES, pre-deploy count in DEPLOY_RUNBOOK. Old app on migrated data verified once by script.
