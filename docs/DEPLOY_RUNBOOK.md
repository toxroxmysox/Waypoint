# Waypoint redeploy runbook — steady-state (main → basecamp)

The **repeatable** procedure for shipping a new `main` to the live basecamp container.
For the one-time Fly.io→NAS migration see `docs/archive/NAS_MIGRATION_RUNBOOK.md` (historical).
Shared infra facts (SSH, layout, Caddy, backups) are canonical in `homeserver-stacks/BASECAMP.md`.

## The script (#610, ADR-0030)

The normal way to ship. The steps below explain it and are the manual fallback.

```bash
node scripts/deploy.mjs prepare          # origin/main; never changes the live app
node scripts/deploy.mjs live <sha>       # only after Scott has typed "deploy" for that sha
```

`--dry-run` on either lists the steps. Bump the version (section 0) first. `prepare` rehearses on a copy of the backup and fails on any row-count change you have not explained with `--expect items=+3,suggestions=-3`. It also fails if a collection or field the old version reads is gone, retyped or newly required; it does **not** prove that old code works under changed access rules. Removing something is the second of two releases: once the live version no longer reads it, pass `--removes collection.field`. An agent runs `live` in the background (it can take minutes); if it is cut off, `node scripts/deploy.mjs back <sha>` puts the previous version back. `live` goes back by itself if a check fails, and never restores the database. The one-off dry runs in section 1b are still yours to do.

**This deploys a data migration on real data. Every run: backup first, verify after, never touch `data/` or `waypoint.env`.**

## Facts (constant)

|                     |                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------- | --- | ---- |
| Box (Tailscale)     | `vandenwarsen@100.82.71.103` (tailnet only; MagicDNS `basecamp`)                                |
| Stack dir           | `/volume1/docker/stacks/waypoint/`                                                              |
| Build context       | `./repo` (app source; `image: waypoint:local`)                                                  |
| Data (DO NOT TOUCH) | `./data` → container `/data` · secrets `./waypoint.env` (chmod 600)                             |
| Container           | `waypoint` @ `100.82.71.103:8091` → internal `:8080`; public `app.vandenwarsen.com` (CF Tunnel) |
| No git on NAS       | source ships via `git archive <sha>                                                             | ssh | tar` |
| PB admin creds      | `$PB_ADMIN_EMAIL` / `$PB_ADMIN_PASSWORD` — env vars **inside** the container                    |

## 0. Bump the version (before you pick the SHA)

`package.json` `version` is the single source for the app version. It feeds the footer ("Waypoint 3.0.0" on More and Profile) and the service-worker cache namespace (`kit.version.name` in `svelte.config.js`, #447). Offline caches roll when it changes, not on every build, so a deploy that ships user-visible change needs a new version or devices keep the old cache set.

Edit `version` in `package.json` (semver: major = a release like 3.0, minor = new features, patch = fixes) and commit it to `main`. The SHA you deploy must contain that commit.

## Pre-flight (on the Mac)

```bash
cd /Users/Scott/Waypoint
git fetch origin && git log --oneline -1 origin/main   # the SHA you intend to deploy
SHA=$(git rev-parse origin/main)                        # or pin an explicit commit
VERSION=$(git show "$SHA:package.json" | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).version")
git tag -l "v$VERSION"                                  # must print nothing: a tag already exists = you forgot to bump
pnpm check && pnpm test:unit                            # main must be green before it ships
```

First connection of a session may need the host key: prepend
`ssh -o StrictHostKeyChecking=accept-new vandenwarsen@100.82.71.103 …` once.

## 1. Backup first (rollback point — non-negotiable)

PB built-in backup = consistent (WAL-checkpointed DB + storage). Triggered via the admin API inside the container:

```bash
ssh vandenwarsen@100.82.71.103 'docker exec waypoint sh -c '"'"'
TOKEN=$(curl -s -X POST http://localhost:8090/api/collections/_superusers/auth-with-password \
  -H "Content-Type: application/json" \
  -d "{\"identity\":\"$PB_ADMIN_EMAIL\",\"password\":\"$PB_ADMIN_PASSWORD\"}" \
  | grep -o "\"token\":\"[^\"]*\"" | sed "s/.*://;s/\"//g")
[ -n "$TOKEN" ] || { echo AUTH-FAILED; exit 1; }
curl -s -X POST http://localhost:8090/api/backups \
  -H "Authorization: $TOKEN" -H "Content-Type: application/json" \
  -d "{\"name\":\"predeploy_<SHA>.zip\"}" -w "\nHTTP %{http_code}\n"
'"'"''
# Expect HTTP 204. Confirm: ls -la /volume1/docker/stacks/waypoint/data/backups/
```

(`<SHA>` → the short commit. Backups live at `data/backups/` on the box.)

## 1b. Count, and dry-run any data migration (before shipping)

Record row counts for every collection via the admin API (same TOKEN trick as step 1), and save them to a file. For each **data** migration in `git diff --name-only <deployed> <SHA> -- backend/pb_migrations`, run its own filter read-only against live, so you know the exact number of rows it will rewrite. (Example, v3.0.0: `0073` predicted 10 notification bodies; the boot log said `rewrote 10 notification bodies, 0 tombstone names`.) After the deploy, diff the counts. The only differences allowed are the ones you predicted.

**#608 (ADR-0029) — waiting suggestions become items. Scott sees these counts before the deploy.** Read-only, superuser token as in step 1:

- trips with auto-approve off: `GET /pb/api/collections/trips/records?perPage=1&filter=(auto_approve_suggestions=false)` → `totalItems`
- waiting suggestions (rows `0092` turns into items): `GET /pb/api/collections/suggestions/records?perPage=1&filter=(status='pending'%26%26target_type='new_item')` → `totalItems`
- suggestion votes: `GET /pb/api/collections/suggestion_votes/records?perPage=1` → `totalItems`

Afterwards `items` is up by exactly the waiting count and no waiting rows remain.

**v3.2 (#503/#411) — duplicate phase starts.** #411's tiling hooks assume no two phases of a trip share a `start_date` (review M2). Before shipping v3.2, dry-run on live (admin API, read-only): list phases sorted by `trip,start_date` and look for any trip with two rows on the same day. Expect 0. Anything else is a hard stop: surface the trips to Scott; fix by hand, never by script.

**v3.2.1 (#506) — viewers in expense splits.** Run `PUBLIC_PB_URL=http://127.0.0.1:8091/pb node scripts/audit-viewer-splits.mjs` on basecamp (read-only). It lists every expense that names a current viewer as payer or in its split, with a proposed fix each. Hard stop: surface the list to Scott; nothing is rewritten without his OK. The new hook only blocks _changing_ a split to include a viewer, so un-fixed rows still save on unrelated edits.

**v3.2.1 (#519) — cross-trip relations.** New validate hooks check only changed fields, so existing rows are untouched. No dry-run needed.

**v3.6 (#603) — expense currency.** `0094` changes the schema only (four new `expenses` fields; `amount_usd` may now be empty or 0), so row counts stay the same. PocketBase inside the container now calls `https://api.frankfurter.dev` for exchange rates (at save time and every 15 minutes). Nothing to set: leave `WAYPOINT_RATES_URL` unset. No test calls the live service, so after the deploy add one local-currency expense with blank dollars and check it shows `~$`.

**v3.2 — `MCP_WRITES`.** AI writes (propose/commit/revert) are on unless `waypoint.env` sets `MCP_WRITES=off`, which removes the write tools from every connection. Flipping it needs a container restart (step 3). Default: leave it unset (on).

**v3.1.1 — glance tile.** `GET /api/glance` 401s until `waypoint.env` sets `WAYPOINT_GLANCE_TOKEN` and 503s until `WAYPOINT_GLANCE_EMAILS` names at least one user. Add both before step 3 if the Homepage tile should work; leaving them unset is safe.

## 2. Ship the source (additive swap; never clobbers data/ or .env)

Extract into a fresh dir, check it, then swap with two `mv`s. Nothing is deleted. (The `rm -rf` one-liner is refused by the permission classifier, and the old trees are cheap to keep.)

```bash
git archive --format=tar "$SHA" | ssh vandenwarsen@100.82.71.103 "
cd /volume1/docker/stacks/waypoint && mkdir repo_incoming_$SHORT && tar -xf - -C repo_incoming_$SHORT &&
echo remote files: \$(find repo_incoming_$SHORT -type f | wc -l) && ls repo_incoming_$SHORT/backend/pb_migrations | tail -8"
git ls-tree -r --name-only "$SHA" | wc -l        # must equal the remote file count
ssh vandenwarsen@100.82.71.103 "cd /volume1/docker/stacks/waypoint && mv repo repo_prev_<oldsha> && mv repo_incoming_$SHORT repo"
```

`repo_prev_<oldsha>` is the same-host rollback of the source. Also copy the backup zip out of `data/` (`predeploy_copies/`). The NAS has no `unzip`; check the zip with `python3 -c "import zipfile; print(zipfile.ZipFile('<zip>').testzip())"` (`None` = intact).

## 3. Rebuild + restart

```bash
ssh vandenwarsen@100.82.71.103 \
  'cd /volume1/docker/stacks/waypoint && docker compose up -d --build 2>&1 | tail -15'
# Old container keeps serving during the build; it is recreated only at the end.
# PB applies any new migrations on boot.
```

## 4. Verify (every deploy)

```bash
ssh vandenwarsen@100.82.71.103 '
sleep 12
docker ps --filter name=waypoint --format "{{.Names}} {{.Status}}"   # want: Up … (healthy)
docker logs waypoint 2>&1 | grep -iE "migrat|smtp\.pb|ratelimit\.pb|error|panic|Server started" | tail -15
'
# Boot log MUST show: "smtp.pb.js: SMTP configured" (else OTP login is silently dead),
# the ratelimit line, "Server started", and NO error/panic.

# Data intact + any migration backfill sane (counts via admin API, same TOKEN trick as step 1):
#   trips / items totalItems unchanged from before; spot-check the migration's effect.

# Public edge (tunnel + security headers) from anywhere:
curl -sS -I https://app.vandenwarsen.com/ | grep -iE 'HTTP/|content-type-options|frame-options|strict-transport|referrer-policy|permissions-policy'
# Want 200/303 + nosniff, X-Frame DENY, HSTS, Referrer-Policy, Permissions-Policy.

# MCP connector (v3.1+): token endpoint through the tunnel, metadata, auth gate.
curl -s -XPOST https://app.vandenwarsen.com/oauth/token -d grant_type=refresh_token -d refresh_token=x
# Want {"error":"invalid_grant",...} JSON: that path looks the token up as the PB superuser, so it
# also proves PB_ADMIN_* match a prod superuser (bad creds → 500). A 403 = the token-origin shim
# isn't running (start.sh must launch deploy/server.mjs); an HTML page = a Cloudflare challenge.
curl -s https://app.vandenwarsen.com/.well-known/oauth-authorization-server | grep -o '"client_id_metadata_document_supported":true'
curl -s -o /dev/null -w '%{http_code}\n' -XPOST https://app.vandenwarsen.com/mcp   # want 401
```

`curl -s https://app.vandenwarsen.com/_app/version.json` must report the new version, which proves the build without logging in.
Then load `https://app.vandenwarsen.com` and **send yourself an OTP** to confirm end-to-end login. The Profile page footer must read `Waypoint {version}` (anything else means a stale build or a cached shell).

## 4b. Tag the release (only after verify passes)

```bash
git tag -a "v$VERSION" "$SHA" -m "Waypoint $VERSION"   # the exact SHA that shipped
git push origin "v$VERSION"
```

No tag for a failed or rolled-back deploy: `v{version}` marks what was live.

## 5. Rollback (if verify fails)

```bash
ssh vandenwarsen@100.82.71.103 '
cd /volume1/docker/stacks/waypoint &&
# restore the pre-deploy DB+storage from the backup zip, then the prior source, then rebuild:
# (PB restore: Admin UI → Settings → Backups → Restore "predeploy_<SHA>.zip", OR the restore API)
mv repo repo_broken && mv repo_prev_<oldsha> repo &&
docker compose up -d --build'
```

The migration is append-only + idempotent, so a forward re-deploy is usually safer than a restore;
restore from the backup only if data looks wrong.

## Gotchas (learned the hard way)

- **Never `cp data.db`** — misses the WAL → torn DB. Use PB's backup (step 1).
- The sync (step 2) targets only `repo/`. `data/` and `waypoint.env` are siblings — leave them.
- Missing/empty `SMTP_*` in `waypoint.env` → OTP login silently dead with no error. Check the boot log.
- `git archive` ships tracked files at the SHA; a fresh `repo/` (swap, not overlay) avoids stale deleted files lingering.
- UGOS firmware updates flip SSH "Local network only" back ON (tailnet SSH times out) — toggle it OFF on the box after any NAS update.
