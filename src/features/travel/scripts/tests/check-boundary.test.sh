#!/usr/bin/env bash
# Travel-only path guard tests for check-boundary.sh.
# Each case operates inside a throwaway temp git repository.
set -uo pipefail
script=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/check-boundary.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

failures=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1"; echo "$out" | head -20; failures=$((failures + 1)); }

repo_git() {
  git -C "$work/repo" -c user.name=test -c user.email=test@example.invalid -c core.autocrlf=false "$@"
}

write() { # path
  mkdir -p "$work/repo/$(dirname "$1")"
  echo "$1" >>"$work/repo/$1"
}

commit() { repo_git add -A && repo_git commit -qm change; }

fresh() {
  rm -rf "$work/repo"
  git init -q -b main "$work/repo"
  write src/components/map/Map.tsx
  write src/features/travel/index.ts
  commit
  repo_git checkout -qb travel-change
}

check() { # [base]
  out=$(cd "$work/repo" && bash "$script" "${1:-main}" 2>&1)
  status=$?
}

# c1: committed change to a teammate UI file exits 1 and names it.
fresh
write src/components/map/AnyFile.tsx
commit
check
if [[ $status -eq 1 && "$out" == *src/components/map/AnyFile.tsx* ]]; then
  pass "c1 committed change to teammate UI file exits 1 and names it"
else
  fail "c1 expected exit 1 naming src/components/map/AnyFile.tsx, got exit $status"
fi

# c2: committed changes under src/features/travel/ and .github/workflows/travel.yml pass.
fresh
write src/features/travel/api/app.ts
write .github/workflows/travel.yml
commit
check
if [[ $status -eq 0 ]]; then
  pass "c2 committed changes under src/features/travel/ and travel.yml pass"
else
  fail "c2 expected exit 0, got exit $status"
fi

# c3: moving a teammate file into src/features/travel/ exits 1 and names its old path.
fresh
repo_git mv src/components/map/Map.tsx src/features/travel/Map.tsx
commit
check
if [[ $status -eq 1 && "$out" == *src/components/map/Map.tsx* ]]; then
  pass "c3 moving a teammate file into travel/ exits 1 and names its old path"
else
  fail "c3 expected exit 1 naming src/components/map/Map.tsx, got exit $status"
fi

# c4: unknown base ref fails the check.
fresh
write src/features/travel/api/app.ts
commit
check origin/missing
if [[ $status -ne 0 ]]; then
  pass "c4 unknown base ref fails the check"
else
  fail "c4 expected non-zero exit for unknown base, got exit $status"
fi

# c5: staged change outside travel/ fails.
fresh
write src/features/food/index.ts
repo_git add src/features/food/index.ts
check
if [[ $status -eq 1 && "$out" == *src/features/food/index.ts* ]]; then
  pass "c5 staged change outside travel/ exits 1 and names it"
else
  fail "c5 expected exit 1 naming src/features/food/index.ts, got exit $status"
fi

# c6: untracked file outside travel/ fails.
fresh
write src/config/oops.ts
check
if [[ $status -eq 1 && "$out" == *src/config/oops.ts* ]]; then
  pass "c6 untracked file outside travel/ exits 1 and names it"
else
  fail "c6 expected exit 1 naming src/config/oops.ts, got exit $status"
fi

# c7: untracked file inside src/features/travel/ passes.
fresh
write src/features/travel/new_slice.ts
check
if [[ $status -eq 0 ]]; then
  pass "c7 untracked file inside src/features/travel/ passes"
else
  fail "c7 expected exit 0, got exit $status"
fi

# c8: modifying a teammate workflow (.github/workflows/food.yml) fails.
fresh
write .github/workflows/food.yml
commit
check
if [[ $status -eq 1 && "$out" == *.github/workflows/food.yml* ]]; then
  pass "c8 teammate workflow .github/workflows/food.yml exits 1 and names it"
else
  fail "c8 expected exit 1 naming .github/workflows/food.yml, got exit $status"
fi

exit $((failures > 0))
