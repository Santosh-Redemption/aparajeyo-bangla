#!/usr/bin/env bash
# Travel-only path guard: Travel changes may touch ONLY src/features/travel/**
# and .github/workflows/travel.yml.
#
#   check-boundary.sh [base]   check committed diff since base...HEAD plus staged,
#                              unstaged, and untracked files. `base` defaults to origin/main.
set -euo pipefail

base=${1:-origin/main}

# A failed diff must fail the check (e.g. unknown base ref), so never pipe it directly.
# --no-renames lists both sides of a move: moving a teammate file into travel/ still flags the old path.
committed=$(git -c core.quotePath=false diff --name-only --no-renames "$base...HEAD")
staged=$(git -c core.quotePath=false diff --cached --name-only --no-renames)
unstaged=$(git -c core.quotePath=false diff --name-only --no-renames)
untracked=$(git -c core.quotePath=false ls-files --others --exclude-standard)

all_changed=$(printf '%s\n%s\n%s\n%s\n' "$committed" "$staged" "$unstaged" "$untracked" | LC_ALL=C sort -u)
outside=$(grep -v -E '^(src/features/travel/|\.github/workflows/travel\.yml$|$)' <<<"$all_changed" || true)

if [[ -n "$outside" ]]; then
  echo "Travel changes touch files outside src/features/travel/** or .github/workflows/travel.yml:" >&2
  echo "$outside" >&2
  exit 1
fi
