#!/usr/bin/env bash
# Merge upstream openGym (DuarteSantos8/openGym, main) into a temporary branch and run the checks.
#
# Usage:
#   bash scripts/upstream-sync.sh                 merge into main, run every check
#   bash scripts/upstream-sync.sh --quick         run only the api suite and the nutrition tests
#   bash scripts/upstream-sync.sh [--quick] BASE  same, but base the sync branch on BASE
#
# Creates upstream-sync/<date>. It never pushes and never merges into main. When the checks
# pass, review the branch and merge it yourself. See docs/nutrition/UPSTREAM.md.
set -euo pipefail

UPSTREAM_URL=https://github.com/DuarteSantos8/openGym.git
QUICK=0
BASE=main

for arg in "$@"; do
  case "$arg" in
    --quick) QUICK=1 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) BASE=$arg ;;
  esac
done

die() { echo "error: $*" >&2; exit 1; }

ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || die "not inside a git repository"
cd "$ROOT"

# Untracked files (data/, local settings) do not block a merge, so only tracked changes count.
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  die "the working tree has uncommitted changes; commit or stash them first"
fi

ORIG=$(git symbolic-ref --short HEAD 2>/dev/null) || die "detached HEAD; check out a branch first"
git rev-parse --verify --quiet "refs/heads/$BASE" >/dev/null || die "no local branch called $BASE"

if ! git remote get-url upstream >/dev/null 2>&1; then
  echo "Adding remote 'upstream' -> $UPSTREAM_URL"
  git remote add upstream "$UPSTREAM_URL"
fi

echo "Fetching upstream main..."
git fetch --no-tags upstream '+refs/heads/main:refs/remotes/upstream/main'

if git merge-base --is-ancestor upstream/main "$BASE"; then
  echo "Up to date: upstream/main is already in $BASE. Nothing to do."
  exit 0
fi

BRANCH="upstream-sync/$(date +%F)"
git rev-parse --verify --quiet "refs/heads/$BRANCH" >/dev/null \
  && die "branch $BRANCH already exists; delete it (git branch -D $BRANCH) and run again"

if [ "$ORIG" != "$BASE" ]; then
  git switch "$BASE"
fi
git switch -c "$BRANCH"

echo "Merging upstream/main into $BRANCH..."
if ! git merge --no-ff --no-edit upstream/main; then
  echo
  echo "The merge did not complete. Files in conflict:"
  git diff --name-only --diff-filter=U | while IFS= read -r f; do
    if grep -q 'nutrition[:]' "$f"; then
      echo "  $f    <- has fork edits (see docs/nutrition/UPSTREAM.md)"
    else
      echo "  $f"
    fi
  done
  git merge --abort
  git switch "$ORIG"
  git branch -D "$BRANCH"
  echo
  echo "Merge aborted. You are back on $ORIG and $BRANCH is deleted. Nothing was changed."
  exit 1
fi

FAILED=0
RESULTS=()

# Run one check. A failure is recorded and the others still run.
check() {
  local name=$1
  shift
  echo
  echo "== $name"
  if "$@"; then
    RESULTS+=("PASS  $name")
  else
    RESULTS+=("FAIL  $name")
    FAILED=1
  fi
}

# Run a command in one of the repository's folders.
run_in() {
  local dir=$1
  shift
  (cd "$ROOT/$dir" && "$@")
}

echo
echo "Installing dependencies..."
run_in api npm ci --omit=optional --no-audit --no-fund
run_in frontend npm ci --ignore-scripts --no-audit --no-fund
if [ "$QUICK" -eq 0 ]; then
  run_in . npm ci --no-audit --no-fund
  run_in mcp npm ci --no-audit --no-fund
fi

check "API suite" run_in api npm test
check "API nutrition tests" run_in api sh -c 'node --test test/nutrition-*.test.js'
check "Frontend nutrition tests" run_in frontend npx vitest run src/nutrition

if [ "$QUICK" -eq 0 ]; then
  check "Frontend suite" run_in frontend npx vitest run
  check "MCP suite" run_in mcp npm test
  check "Generated catalogue" run_in . node scripts/catalogue/build.mjs --check
  check "Generated coach assets" run_in . node scripts/build-coach-assets.mjs --check
  check "Generated API docs" run_in . node scripts/build-api-docs.mjs --check
  check "Locale packs" run_in frontend node scripts/check-locales.mjs
  check "Source strings (strict)" run_in frontend node scripts/check-source-strings.mjs --strict
  check "Frontend build" run_in frontend npx vite build
fi

echo
echo "== Summary"
printf '  %s\n' "${RESULTS[@]}"
echo
echo "You are on $BRANCH. Nothing was pushed."
if [ "$FAILED" -eq 0 ]; then
  echo "All checks passed. When you have read the diff, merge it yourself:"
  echo "  git switch $BASE && git merge --no-ff $BRANCH"
  echo "  git branch -d $BRANCH"
else
  echo "Some checks failed. Fix them on $BRANCH, or leave the branch and go back to $BASE."
fi
exit "$FAILED"
