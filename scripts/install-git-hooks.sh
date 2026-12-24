#!/bin/sh
# Install the pre-commit shim (#605). The shim lives in the shared hooks dir and
# runs the current worktree's scripts/pre-commit.sh, if that branch has one.
hook="$(git rev-parse --git-path hooks 2>/dev/null)/pre-commit" || exit 0
[ -e "$hook" ] && ! grep -q 'waypoint-pre-commit' "$hook" && {
	echo "install-git-hooks: $hook already exists, left alone" >&2
	exit 0
}
mkdir -p "$(dirname "$hook")" || exit 0
cat > "$hook" <<'HOOK'
#!/bin/sh
# waypoint-pre-commit
script="$(git rev-parse --show-toplevel)/scripts/pre-commit.sh"
[ -f "$script" ] && exec sh "$script"
exit 0
HOOK
chmod +x "$hook"
