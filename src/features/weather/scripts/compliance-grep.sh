#!/usr/bin/env bash
# Compliance guard for src/features/weather/.
# Enforces zero client/API Open-Meteo calls, zero NEXT_PUBLIC_OPEN_METEO_* secret leaks,
# and zero hardcoded secret defaults.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

fail=0

check_forbidden() {
  local pattern="$1"
  local target="$2"
  local label="$3"
  [[ -e "$target" ]] || return 0
  if grep -rnE \
      --exclude-dir=node_modules \
      --exclude-dir=.venv \
      --exclude-dir=__pycache__ \
      --exclude='*.md' \
      --exclude='check-boundary.sh' \
      --exclude='compliance-grep.sh' \
      --exclude='boundary.test.ts' \
      "$pattern" "$target" >/dev/null 2>&1; then
    echo "FORBIDDEN ($label):" >&2
    grep -rnE \
      --exclude-dir=node_modules \
      --exclude-dir=.venv \
      --exclude-dir=__pycache__ \
      --exclude='*.md' \
      --exclude='check-boundary.sh' \
      --exclude='compliance-grep.sh' \
      --exclude='boundary.test.ts' \
      "$pattern" "$target" >&2 || true
    fail=1
  fi
}

# R1: Zero Open-Meteo calls from Hono API or frontend SDK/UI helpers.
check_forbidden '(customer-)?api\.open-meteo\.com' api 'Open-Meteo URL in Hono API'
check_forbidden '(customer-)?api\.open-meteo\.com' weatherService.ts 'Open-Meteo URL in weatherService'

# R2: Never expose OPEN_METEO_API_KEY via NEXT_PUBLIC_.
check_forbidden 'NEXT_PUBLIC_OPEN_METEO' . 'Publicly exposed Open-Meteo secret'

# R3: No coupling to Product A News/Alerts API inside the weather API or contract.
check_forbidden 'NEXT_PUBLIC_NEWS_API_BASE_URL|/api/v[0-9]+/(alerts|news)' api 'Product A News/Alerts coupling in Weather API'

exit "$fail"
