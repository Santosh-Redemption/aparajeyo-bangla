#!/usr/bin/env bash
# Weather track isolation guard (mirrors src/features/food/scripts/check-boundary.sh
# and src/features/travel/scripts/check-boundary.sh):
# 1. Weather-only PR check (`--pr [base]`): ensures branch changes stay inside allowed weather paths.
# 2. Import & Open-Meteo boundary check (default, always run):
#    - UI/other features import ONLY from `@/features/weather` barrel (never `@/features/weather/...`).
#    - Zero calls/URLs to `api.open-meteo.com` or `customer-api.open-meteo.com` outside `workers/`.
#    - Zero cross-feature imports (`@/features/food`, `@/features/travel`) inside `src/features/weather/`.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$repo_root"

mode="${1:---imports}"

check_static_boundaries() {
  local fail=0

  # 1. Forbid deep imports `@/features/weather/...` anywhere in src/ or tests/.
  if grep -rnE '@/features/weather/' src tests \
      --exclude-dir=node_modules --exclude-dir=.venv \
      --exclude='boundary.test.ts' --exclude='check-boundary.sh' >/dev/null 2>&1; then
    echo "BOUNDARY VIOLATION: deep import from @/features/weather/* (import from @/features/weather barrel only):" >&2
    grep -rnE '@/features/weather/' src tests \
      --exclude-dir=node_modules --exclude-dir=.venv \
      --exclude='boundary.test.ts' --exclude='check-boundary.sh' >&2 || true
    fail=1
  fi

  # 2. Forbid Open-Meteo API hosts outside src/features/weather/workers/.
  if grep -rnE '(customer-)?api\.open-meteo\.com' src \
      --exclude-dir=workers --exclude-dir=node_modules --exclude-dir=.venv \
      --exclude='*.md' --exclude='check-boundary.sh' --exclude='compliance-grep.sh' \
      --exclude='boundary.test.ts' >/dev/null 2>&1; then
    echo "BOUNDARY VIOLATION: Open-Meteo URL referenced outside src/features/weather/workers/:" >&2
    grep -rnE '(customer-)?api\.open-meteo\.com' src \
      --exclude-dir=workers --exclude-dir=node_modules --exclude-dir=.venv \
      --exclude='*.md' --exclude='check-boundary.sh' --exclude='compliance-grep.sh' \
      --exclude='boundary.test.ts' >&2 || true
    fail=1
  fi

  # 3. Forbid cross-feature imports inside src/features/weather/.
  if grep -rnE '@/features/(food|travel|chatbot)' src/features/weather \
      --exclude-dir=node_modules --exclude-dir=.venv --exclude='boundary.test.ts' \
      --exclude='check-boundary.sh' >/dev/null 2>&1; then
    echo "BOUNDARY VIOLATION: src/features/weather/ imports from another feature vertical:" >&2
    grep -rnE '@/features/(food|travel|chatbot)' src/features/weather \
      --exclude-dir=node_modules --exclude-dir=.venv --exclude='boundary.test.ts' \
      --exclude='check-boundary.sh' >&2 || true
    fail=1
  fi

  return "$fail"
}

check_pr_paths() {
  local base="${1:-origin/main}"
  local changed
  changed=$(git -c core.quotePath=false diff --name-only --no-renames "$base...HEAD")
  local outside
  outside=$(grep -v -E '^(src/features/weather/|\.agents/rules/weather-track\.md$|\.agents/skills/weather-verify/|\.env\.example$|\.github/workflows/weather\.yml$|$)' <<<"$changed" || true)
  if [[ -n "$outside" ]]; then
    echo "Weather PR touches files outside allowed weather paths:" >&2
    echo "$outside" >&2
    return 1
  fi
}

case "$mode" in
  --imports)
    check_static_boundaries
    ;;
  --pr)
    check_static_boundaries
    check_pr_paths "${2:-origin/main}"
    ;;
  *)
    # Backwards-compatible with `check-boundary.sh [base]` signature from food/travel.
    check_static_boundaries
    check_pr_paths "$mode"
    ;;
esac
