#!/bin/sh
# #605 — format staged files so formatting can never turn a CI run red.
# Run by the .git/hooks shim that scripts/install-git-hooks.sh writes.
cd "$(git rev-parse --show-toplevel)" || exit 0
PRETTIER=node_modules/.bin/prettier
[ -x "$PRETTIER" ] || { echo "pre-commit: prettier not installed, skipping (pnpm install)" >&2; exit 0; }

git diff --cached --name-only --diff-filter=ACMR | while IFS= read -r f; do
	if git diff --quiet -- "$f"; then
		"$PRETTIER" --write --ignore-unknown --log-level warn "$f" && git add -- "$f"
	else
		# Partially staged: reformatting would stage the rest too.
		"$PRETTIER" --check --ignore-unknown --log-level warn "$f" ||
			echo "pre-commit: $f is partly staged and unformatted, left as is" >&2
	fi
done
