"""#610 / ADR-0030: the server side of a release. Piped to `python3 -` on the box
by scripts/deploy.mjs, so the script that runs is the one in the checkout.
Stdlib only. Every command prints one JSON object as its last line.

Secrets stay inside the running container: nothing here reads waypoint.env.
"""

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import zipfile

STACK = os.environ.get("WAYPOINT_STACK", "/volume1/docker/stacks/waypoint")
CONTAINER = "waypoint"
LIVE_TAG = "waypoint:local"
KEEP = 5
LOG_BAD = re.compile(r"\b(error|panic)\b|failed to apply", re.I)

# Runs under node, inside an image (box) or locally (rehearsal test). Reads only.
INSPECT_JS = r"""
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.env.DB_PATH || '/data/data.db', { readOnly: true });
const counts = {};
const schema = {};
for (const c of db.prepare('select name, type, system, fields, indexes, listRule, viewRule, createRule, updateRule, deleteRule from _collections').all()) {
  if (c.system || c.name.startsWith('_') || c.type === 'view') continue;
  counts[c.name] = db.prepare('select count(*) as n from "' + c.name + '"').get().n;
  const fields = {};
  for (const f of JSON.parse(c.fields)) {
    fields[f.name] = { type: f.type, required: !!f.required, values: f.values || null };
  }
  schema[c.name] = {
    fields,
    unique: JSON.parse(c.indexes || '[]').filter((i) => /create\s+unique/i.test(i)),
    rules: [c.listRule, c.viewRule, c.createRule, c.updateRule, c.deleteRule]
  };
}
console.log(JSON.stringify({ counts, schema }));
"""


class Failed(Exception):
    pass


def run(args, stdin=None, check=True, env=None):
    p = subprocess.run(args, input=stdin, capture_output=True, text=True, env=env)
    if check and p.returncode != 0:
        tail = (p.stderr or p.stdout).strip()[-800:]
        raise Failed("%s failed: %s" % (" ".join(args[:3]), tail))
    return p


def clean_id(value):
    if not re.fullmatch(r"[A-Za-z0-9_-]{4,64}", value):
        raise Failed("bad identifier %r" % value)
    return value


def release_dir(sha):
    return os.path.join(STACK, "releases", clean_id(sha))


def read_manifest(sha):
    path = os.path.join(release_dir(sha), "manifest.json")
    if not os.path.exists(path):
        raise Failed("%s was never prepared" % sha)
    with open(path) as f:
        return json.load(f)


def tree_hash(root):
    h = hashlib.sha256()
    for base, dirs, files in os.walk(root):
        dirs.sort()
        for name in sorted(files):
            path = os.path.join(base, name)
            h.update(os.path.relpath(path, root).encode())
            with open(path, "rb") as f:
                h.update(f.read())
    return h.hexdigest()


def image_id(ref):
    return run(["docker", "image", "inspect", "-f", "{{.Id}}", ref]).stdout.strip()


def running_image():
    return run(["docker", "inspect", "-f", "{{.Image}}", CONTAINER]).stdout.strip()


# --- rehearsal ---------------------------------------------------------------


def compare(before, after, expect):
    """What the new version did to the copy: (problems, warnings, row changes)."""
    problems, warnings, changes = [], [], {}
    for table in sorted(set(before["counts"]) | set(after["counts"])):
        delta = after["counts"].get(table, 0) - before["counts"].get(table, 0)
        if delta:
            changes[table] = delta
        if delta != expect.get(table, 0):
            problems.append(
                "rows: %s changed by %+d, expected %+d" % (table, delta, expect.get(table, 0))
            )
    for name, old in before["schema"].items():
        new = after["schema"].get(name)
        if not new:
            problems.append("old version would break: collection %s is gone" % name)
            continue
        for field, was in old["fields"].items():
            now = new["fields"].get(field)
            if not now:
                problems.append("old version would break: %s.%s is gone" % (name, field))
            elif now["type"] != was["type"]:
                problems.append("old version would break: %s.%s changed type" % (name, field))
            elif now["required"] and not was["required"]:
                problems.append("old version would break: %s.%s became required" % (name, field))
            elif was["values"] and set(was["values"]) - set(now["values"] or []):
                problems.append("old version would break: %s.%s lost a choice" % (name, field))
        for field, now in new["fields"].items():
            if field not in old["fields"] and now["required"]:
                problems.append(
                    "old version would break: new required field %s.%s" % (name, field)
                )
        if set(new["unique"]) - set(old["unique"]):
            warnings.append("new unique index on %s: check the old version's writes" % name)
        if new["rules"] != old["rules"]:
            warnings.append("access rules changed on %s: check the old version still can" % name)
    return problems, warnings, changes


def rehearse(runner, expect):
    """Copy of the data, new version, then old version on what the new one left."""
    before = runner.inspect()
    log = runner.boot("new")
    bad = [line for line in log.splitlines() if LOG_BAD.search(line)]
    if bad:
        raise Failed("new version logged errors on the copy: " + " | ".join(bad[:5]))
    after = runner.inspect()
    problems, warnings, changes = compare(before, after, expect)
    if not problems:
        log = runner.boot("old")
        problems = [
            "old version on updated data logged: " + line
            for line in log.splitlines()
            if LOG_BAD.search(line)
        ][:5]
        final = runner.inspect()
        if final["counts"] != after["counts"]:
            problems.append("old version changed row counts just by starting")
    if problems:
        raise Failed("; ".join(problems))
    return {"changes": changes, "warnings": warnings}


class DockerRunner:
    """No network and no env file: it can't send mail, call out or be reached."""

    def __init__(self, data, new_image, old_image):
        self.data = data
        self.images = {"new": new_image, "old": old_image}

    def inspect(self):
        out = run(
            ["docker", "run", "--rm", "-i", "--network", "none", "-v", self.data + ":/data",
             "--entrypoint", "node", self.images["new"], "-"],
            stdin=INSPECT_JS,
        ).stdout
        return json.loads(out.strip().splitlines()[-1])

    def boot(self, which):
        name = "waypoint-rehearsal"
        run(["docker", "rm", "-f", name], check=False)
        run(
            ["docker", "run", "-d", "--name", name, "--network", "none", "-v", self.data + ":/data",
             "--entrypoint", "/app/backend/pocketbase", self.images[which], "serve",
             "--dir", "/data", "--hooksDir", "/app/backend/pb_hooks",
             "--migrationsDir", "/app/backend/pb_migrations", "--automigrate=false",
             "--http", "127.0.0.1:8090"]
        )
        try:
            for _ in range(120):
                up = run(
                    ["docker", "exec", name, "curl", "-sf", "http://127.0.0.1:8090/api/health"],
                    check=False,
                )
                logs = run(["docker", "logs", name], check=False)
                if up.returncode == 0:
                    return logs.stdout + logs.stderr
                state = run(["docker", "inspect", "-f", "{{.State.Running}}", name], check=False)
                if state.stdout.strip() != "true":
                    break
                time.sleep(1)
            raise Failed(
                "%s version did not start on the copy: %s" % (which, (logs.stdout + logs.stderr)[-800:])
            )
        finally:
            run(["docker", "stop", name], check=False)
            run(["docker", "rm", "-f", name], check=False)


class LocalRunner:
    """The same rehearsal on this machine, for the test (throwaway data only)."""

    def __init__(self, data, new_dir, old_dir, pb, port):
        self.data, self.pb, self.port = data, pb, port
        self.dirs = {"new": new_dir, "old": old_dir}

    def inspect(self):
        env = dict(os.environ, DB_PATH=os.path.join(self.data, "data.db"))
        out = run(["node", "-"], stdin=INSPECT_JS, env=env).stdout
        return json.loads(out.strip().splitlines()[-1])

    def boot(self, which):
        import urllib.request

        src = self.dirs[which]
        log_path = os.path.join(self.data, which + ".log")
        with open(log_path, "w") as log:
            proc = subprocess.Popen(
                [self.pb, "serve", "--dir", self.data,
                 "--hooksDir", os.path.join(src, "pb_hooks"),
                 "--migrationsDir", os.path.join(src, "pb_migrations"),
                 "--automigrate=false", "--hooksWatch=false",
                 "--http", "127.0.0.1:%d" % self.port],
                stdout=log, stderr=log, env={"PATH": os.environ["PATH"]},
            )
        try:
            url = "http://127.0.0.1:%d/api/health" % self.port
            for _ in range(120):
                if proc.poll() is not None:
                    break
                try:
                    urllib.request.urlopen(url, timeout=1)
                    with open(log_path) as f:
                        return f.read()
                except OSError:
                    time.sleep(0.25)
            with open(log_path) as f:
                raise Failed("%s version did not start on the copy: %s" % (which, f.read()[-800:]))
        finally:
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=30)


# --- commands on the box -----------------------------------------------------


def cmd_preflight(_):
    free = shutil.disk_usage(STACK).free
    if free < 5 * 1024 ** 3:
        raise Failed("under 5 GB free on the server")
    with open("/proc/meminfo") as f:
        mem = dict(line.split(":", 1) for line in f)
    if int(mem["MemAvailable"].split()[0]) < 1.5 * 1024 ** 2:
        raise Failed("under 1.5 GB memory available on the server")
    health = run(["docker", "inspect", "-f", "{{.State.Health.Status}}", CONTAINER]).stdout.strip()
    if health != "healthy":
        raise Failed("the live app is %s, not healthy" % health)
    return {"freeGb": free // 1024 ** 3}


BACKUP_SH = r"""
TOKEN=$(curl -s -X POST http://localhost:8090/api/collections/_superusers/auth-with-password \
  -H "Content-Type: application/json" \
  -d "{\"identity\":\"$PB_ADMIN_EMAIL\",\"password\":\"$PB_ADMIN_PASSWORD\"}" \
  | grep -o "\"token\":\"[^\"]*\"" | sed "s/.*://;s/\"//g")
[ -n "$TOKEN" ] || { echo AUTH-FAILED; exit 1; }
"""


def superuser_call(path, body):
    script = BACKUP_SH + (
        "curl -s -o /dev/null -w '%%{http_code}' -X POST http://localhost:8090%s "
        "-H \"Authorization: $TOKEN\" -H 'Content-Type: application/json' -d '%s'\n"
        % (path, json.dumps(body))
    )
    out = run(["docker", "exec", "-i", CONTAINER, "sh", "-s"], stdin=script).stdout.strip()
    if out[-3:] != "204":
        raise Failed("%s answered %s" % (path, out[-40:]))


def cmd_backup(args):
    name = "deploy_%s_%s.zip" % (clean_id(args["sha"])[:12], time.strftime("%Y%m%d%H%M%S"))
    superuser_call("/api/backups", {"name": name})
    source = os.path.join(STACK, "data", "backups", name)
    copies = os.path.join(STACK, "predeploy_copies")
    os.makedirs(copies, exist_ok=True)
    copy = os.path.join(copies, name)
    shutil.copyfile(source, copy)
    with zipfile.ZipFile(copy) as z:
        if z.testzip() is not None or "data.db" not in z.namelist():
            raise Failed("backup %s does not open" % name)
    return {"backup": name}


def cmd_build(args):
    sha = clean_id(args["sha"])
    src = os.path.join(release_dir(sha), "src")
    cfg = json.loads(
        run(["docker", "compose", "--project-directory", STACK, "config", "--format", "json"]).stdout
    )
    build_args = cfg["services"]["waypoint"]["build"].get("args") or {}
    cmd = ["docker", "build", "-t", "waypoint:" + sha]
    for key, value in build_args.items():
        cmd += ["--build-arg", "%s=%s" % (key, value)]
    run(cmd + [src])
    return {"image": image_id("waypoint:" + sha)}


def cmd_rehearse(args):
    sha = clean_id(args["sha"])
    old = running_image()
    scratch = os.path.join(release_dir(sha), "rehearsal")
    remove_scratch(sha)
    os.makedirs(scratch)
    try:
        with zipfile.ZipFile(os.path.join(STACK, "predeploy_copies", args["backup"])) as z:
            z.extractall(scratch)
        result = rehearse(DockerRunner(scratch, "waypoint:" + sha, old), args.get("expect") or {})
    finally:
        remove_scratch(sha)
    manifest = {
        "sha": sha,
        "version": args["version"],
        "imageId": image_id("waypoint:" + sha),
        "previousImageId": old,
        "sourceHash": tree_hash(os.path.join(release_dir(sha), "src")),
        "preparedAt": int(time.time()),
        "expect": args.get("expect") or {},
    }
    with open(os.path.join(release_dir(sha), "manifest.json"), "w") as f:
        json.dump(manifest, f)
    return result


def remove_scratch(sha):
    """The container writes as root, so it also removes."""
    if os.path.exists(os.path.join(release_dir(sha), "rehearsal")):
        run(
            ["docker", "run", "--rm", "--network", "none", "-v", release_dir(sha) + ":/r",
             "--entrypoint", "rm", "waypoint:" + sha, "-rf", "/r/rehearsal"]
        )


def cmd_check_prepared(args):
    sha = args["sha"]
    m = read_manifest(sha)
    if image_id("waypoint:" + sha) != m["imageId"]:
        raise Failed("the built image changed since it was prepared")
    if tree_hash(os.path.join(release_dir(sha), "src")) != m["sourceHash"]:
        raise Failed("the source on the server changed since it was prepared")
    if running_image() != m["previousImageId"]:
        raise Failed("the live app changed since this was prepared: prepare again")
    return {"version": m["version"]}


def cmd_counts(_):
    out = run(["docker", "exec", "-i", CONTAINER, "node", "-"], stdin=INSPECT_JS).stdout
    return {"counts": json.loads(out.strip().splitlines()[-1])["counts"]}


def compose_up():
    run(["docker", "compose", "--project-directory", STACK, "up", "-d", "--no-build"])


def previous_key(m):
    return m["previousImageId"].split(":")[-1][:12]


def cmd_switch(args):
    sha = args["sha"]
    m = read_manifest(sha)
    key = previous_key(m)
    run(["docker", "tag", m["previousImageId"], "waypoint:prev-" + key])
    repo = os.path.join(STACK, "repo")
    kept = os.path.join(STACK, "repo_prev_" + key)
    if os.path.exists(kept):
        os.rename(kept, "%s_%d" % (kept, int(time.time())))
    os.rename(repo, kept)
    shutil.copytree(os.path.join(release_dir(sha), "src"), repo, symlinks=True)
    run(["docker", "tag", m["imageId"], LIVE_TAG])
    compose_up()
    return {}


def cmd_back(args):
    sha = args["sha"]
    m = read_manifest(sha)
    repo = os.path.join(STACK, "repo")
    kept = os.path.join(STACK, "repo_prev_" + previous_key(m))
    if os.path.exists(kept):
        if os.path.exists(repo):
            os.rename(repo, os.path.join(release_dir(sha), "repo_put_back_%d" % int(time.time())))
        os.rename(kept, repo)
    run(["docker", "tag", m["previousImageId"], LIVE_TAG])
    compose_up()
    return verify_box(expect_smtp=False)


def verify_box(expect_smtp=True):
    for _ in range(60):
        health = run(
            ["docker", "inspect", "-f", "{{.State.Health.Status}}", CONTAINER], check=False
        ).stdout.strip()
        if health == "healthy":
            break
        time.sleep(3)
    else:
        raise Failed("container is not healthy after 3 minutes")
    p = run(["docker", "logs", CONTAINER])
    log = p.stdout + p.stderr
    # A restarted container keeps its old log: judge only the latest boot.
    log = log[max(log.rfind("Server started") - 4000, 0):]
    for needed in ["Server started"] + (["smtp.pb.js: SMTP configured"] if expect_smtp else []):
        if needed not in log:
            raise Failed("boot log is missing %r" % needed)
    bad = [line for line in log.splitlines() if LOG_BAD.search(line)]
    if bad:
        raise Failed("boot log: " + " | ".join(bad[:5]))
    return {}


def cmd_verify(_):
    return verify_box()


def cmd_otp(args):
    """PocketBase's test send is synchronous: 204 means the mail service took it."""
    superuser_call(
        "/api/settings/test/email",
        {"email": args["email"], "template": "otp", "collection": "users"},
    )
    return {}


def newest(paths):
    return sorted(paths, key=os.path.getmtime, reverse=True)


def cmd_cleanup(_):
    """Only what this script made. Keeps the newest five of each."""
    root = os.path.join(STACK, "releases")
    releases = newest(
        d for d in (os.path.join(root, n) for n in os.listdir(root))
        if os.path.exists(os.path.join(d, "manifest.json"))
    )
    managed = set()
    for d in releases:
        with open(os.path.join(d, "manifest.json")) as f:
            managed.add("repo_prev_" + previous_key(json.load(f)))
    for d in releases[KEEP:]:
        sha = os.path.basename(d)
        with open(os.path.join(d, "manifest.json")) as f:
            key = previous_key(json.load(f))
        run(["docker", "rmi", "waypoint:" + sha, "waypoint:prev-" + key], check=False)
        shutil.rmtree(os.path.join(STACK, "repo_prev_" + key), ignore_errors=True)
        shutil.rmtree(d, ignore_errors=True)
    copies = os.path.join(STACK, "predeploy_copies")
    zips = newest(
        os.path.join(copies, n) for n in os.listdir(copies) if n.startswith("deploy_")
    )
    for path in zips[KEEP:]:
        run(
            ["docker", "exec", CONTAINER, "rm", "-f", "/data/backups/" + os.path.basename(path)]
        )
        os.remove(path)
    others = sorted(
        n for n in os.listdir(STACK) if n.startswith("repo_") and n not in managed
    )
    return {"notMadeByScript": others}


def main(argv):
    command = argv[0]
    try:
        if command == "rehearse-local":  # data newDir oldDir pbBinary port expectJson
            data, new, old, pb, port, expect = argv[1:]
            result = rehearse(LocalRunner(data, new, old, pb, int(port)), json.loads(expect))
        else:
            args = json.loads(argv[1]) if len(argv) > 1 else {}
            result = globals()["cmd_" + command.replace("-", "_")](args)
        print(json.dumps(dict(result, ok=True)))
    except Exception as e:  # one line back to the Mac, whatever broke
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main(sys.argv[1:])
