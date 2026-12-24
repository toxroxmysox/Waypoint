#!/usr/bin/env bash
# scripts/e2e-isolated.sh — run the Playwright E2E suite against an ISOLATED,
# disposable PocketBase on :8097 instead of the shared dev PB on :8090 (issue
# #91). This stops every test run from leaving throwaway trips in the database
# you actually work in. Builds directly on the clean-PB harness from #67
# (scripts/e2e-clean-pb.sh), which wipes /tmp/pb67, re-applies migrations, and
# serves with this worktree's hooks.
#
# The isolated PB lives in /tmp and is thrown away, so there is nothing to clean
# up afterwards — that is the whole point. Use scripts/clean-dev-trips.mjs only
# for trips that already piled up on :8090.
#
# Usage:  pnpm test:e2e:clean            # whole suite, isolated
#         pnpm test:e2e:clean some.spec  # extra args pass through to playwright
#         E2E_SLOT=1 pnpm test:e2e:clean # second worktree: PB :8098, preview :4174
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# #384 — E2E_SLOT=N gives this run its own PB port, PB data dir and preview port
# (all offset by N), so worktrees on different slots can run the suite at once.
# Slot 0 is the historical :8097 / :4173. Explicit PB_PORT / E2E_PORT / PB_DIR win.
SLOT="${E2E_SLOT:-0}"
PORT="${PB_PORT:-$((8097 + SLOT))}"
export PB_DIR="${PB_DIR:-/tmp/pb67-slot${SLOT}}"
export E2E_PORT="${E2E_PORT:-$((4173 + SLOT))}"
PB_URL="http://127.0.0.1:${PORT}"

# Stand up a fresh, migrated PB on :8097 in the background. e2e-clean-pb.sh
# sources .env.local (WAYPOINT_DEV_MODE + E2E_TEST_EMAIL/E2E_TEST_EMAILS), so the
# dev-fixture routes are enabled on this instance only.
PB_PORT="$PORT" "$ROOT/scripts/e2e-clean-pb.sh" &
PB_PID=$!

cleanup() {
	kill "$PB_PID" 2>/dev/null || true
	# Belt-and-suspenders: kill whatever still holds the port.
	lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | xargs -r kill 2>/dev/null || true
}
trap cleanup EXIT

# Wait for PB to answer (max ~15s).
for _ in $(seq 1 60); do
	if curl -sf "$PB_URL/api/health" >/dev/null 2>&1; then break; fi
	sleep 0.5
done
if ! curl -sf "$PB_URL/api/health" >/dev/null 2>&1; then
	echo "✗ isolated PocketBase did not come up on $PB_URL" >&2
	exit 1
fi

# PUBLIC_PB_URL is inlined into the SvelteKit build, so it must be exported
# BEFORE Playwright's webServer runs `npm run build`. dotenv (in
# playwright.config.ts) won't override an already-set process env, so this wins
# over the :8090 in .env.local for both the app build and the dev-fixture calls.
export PUBLIC_PB_URL="$PB_URL"
# #502 — the MCP server mints user-scoped PB tokens as superuser; this is the
# superuser e2e-clean-pb.sh upserts on the disposable PB.
export PB_ADMIN_EMAIL=admin@e2e.test
export PB_ADMIN_PASSWORD=e2eAdminPass123

# #577: pnpm forwards a literal `--` to the script, and Playwright ignores any
# filter that follows one, so the whole suite ran. Drop it.
args=()
for a in "$@"; do [ "$a" = "--" ] || args+=("$a"); done

cd "$ROOT"
# Not `exec`: that would discard the EXIT trap and orphan the PB on every run.
pnpm exec playwright test ${args[@]+"${args[@]}"}
