# Waypoint — Project Instructions

Collaborative trip-planning PWA: SvelteKit 2 + Svelte 5, Tailwind v4, PocketBase 0.27.2. Live for real users. Terms: `CONTEXT.md`. Decisions: `docs/adr/`. Area rules in `.claude/rules/` load by path.

## Scope

- Release order and the finish line: `docs/ROADMAP.md`. Check new work against it.
- Work that spans sessions or needs a plan traces to a GitHub issue. File issues for bugs and future features you find, not one per task. Small single-session fixes need none.
- Tickets state only what was agreed; mark anything unconfirmed [OPEN].
- Backlog ideas stay until built or removed in an explicit audit; age is no reason to prune.
- "Let's just..." on anything non-trivial is a scope-creep signal: quick fix or rabbit hole? Out of scope goes to an issue.

## Workflow

svw operating model (`svw:workflow`), one ticket or PR per session; split planning and execution when a task needs both. Glossary = `CONTEXT.md`, ADRs = `docs/adr/`, grill records and plans = `docs/plans/YYYY-MM-DD-<topic>/`. Labels and ceremony by type: `docs/agents/triage-labels.md`.

## Stack decisions

- Alternatives to the stack need a clear reason: don't suggest them casually, but say so when a tool can't do the job.
- Auth is email + 6-digit code. No passwords, magic links or OAuth.

## Commands

- Session start: `git status && git log --oneline -5 && pnpm check`.
- Dev: `pnpm dev` and `./backend/start.sh` (never run the pocketbase binary directly: it skips env vars).
- A fresh worktree needs `pnpm install`, `.env.local` copied from the main checkout, and `backend/pocketbase` symlinked to its binary.
- After Svelte changes: `pnpm check`. After DOM changes that add links or buttons: `pnpm test:e2e:clean`.
- Ship no UI or layout change without a 375px screenshot: `pnpm verify:visual`. `vite.config.ts` must keep honouring `PORT`, or preview binds the wrong port.

## Integrating and shipping

Rules paid for in real failures:

- **Migration-dependent? Verify on a fresh PB** (`pnpm test:e2e:clean` / `scripts/e2e-clean-pb.sh`, :8097). Never trust :8090: it migrates only on boot, so mid-session it serves stale schema and gives false results.
- **Removed or renamed a user-facing label, affordance or selector class → `grep -rn '<old text>' tests/`** and fix the assertions in the same commit. Otherwise it's green on the branch, red on merge.
- **A PR adds a dependency → `pnpm install`** before judging `pnpm check` failures.
- **Real or dogfood data (:8090, prod) is a hard stop.** Dry-run, eyeball every match, surface it to Scott. No confidence level overrides this.
- **Merging and pushing (including to `main`) after Claude-side review needs no sign-off. Deploying happens only on Scott's word** (Scott, 2026-10-07).
- **Release branches:** ticket branches start from `origin/release/<x>` and merge back into it, not `main`; desktop worktrees base off `main`, so check out the release branch first.
- **Evidence rule:** every working/broken/true claim states how it was verified. Unverified → label it "inference".
- **E2E: `goto` then click a client-side control → `waitUntil: 'networkidle'`.** A click before hydration silently does nothing. A spec whose tests share data runs `test.describe.configure({ mode: 'serial' })`.
- **Parallel tickets: run a fresh-eyes cross-ticket review before the release PR, and do Scott's visual sweep per wave, not at the end.** Per-ticket reviews miss integration bugs, and the sweep catches UX calls no spec does.
- **Two strikes → step back.** Same error survives two fixes → stop patching, reassess the approach, re-read the matching rules file before a third attempt.

After fixing an unexpected bug that no test or check will catch next time, add one line to the matching rules file.

## Off the table

Multi-currency balances or settle-up (expenses may be entered in any currency, ADR-0028), push notifications, embedded maps, real-time co-editing, native apps, AI-generated itineraries.

## Deployment — basecamp

Home server `basecamp`. Shared infra facts (SSH, `/volume1` layout, Caddy, DNS, restic→B2, secrets) are canonical in `homeserver-stacks/BASECAMP.md`: don't restate them here.

- Stack `/volume1/docker/stacks/waypoint/`; container `waypoint` at host `100.82.71.103:8091` (the tailnet IP, not `127.0.0.1`) → internal `:8080`.
- Public `app.vandenwarsen.com` (Cloudflare Tunnel); `/pb/_/` admin is tailnet-only.
- Runtime secrets are in LastPass and `waypoint.env` on the box.
- **Every release: `node scripts/deploy.mjs`**, explained in `docs/DEPLOY_RUNBOOK.md` (also the manual fallback).
