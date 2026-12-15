#!/usr/bin/env bash
# Compliance guard for src/features/travel/.
# Fails if any forbidden ToS, licensing, hotlink, legacy-dependency, or secret-default
# pattern appears in the Travel feature tree.
#
# Uses ripgrep (RIPGREP / rg) when available, falling back to GNU grep (-rnE) so the
# check runs identically in Linux CI and Windows Git Bash.
# If RIPGREP is explicitly set to a missing binary, fails closed with exit 2.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

use_rg=0
if [[ -n "${RIPGREP:-}" ]]; then
  command -v "$RIPGREP" >/dev/null 2>&1 || {
    echo "compliance-grep: $RIPGREP is not installed" >&2
    exit 2
  }
  rg_bin="$RIPGREP"
  use_rg=1
elif command -v rg >/dev/null 2>&1; then
  rg_bin="rg"
  use_rg=1
elif ! command -v grep >/dev/null 2>&1; then
  echo "compliance-grep: neither rg nor grep is installed" >&2
  exit 2
fi

fail=0

forbid() { # pattern, path, label, [case_flag: -i or ""], [exempt_glob]
  local pattern="$1"
  local target="$2"
  local label="$3"
  local case_flag="${4:-}"
  local exempt="${5:-}"
  local status=0

  [[ -e "$target" ]] || return 0

  if [[ $use_rg -eq 1 ]]; then
    local args=(-n --hidden
      -g '!**/tests/fixtures/**'
      -g '!**/*.md'
      -g '!scripts/compliance-grep.sh'
      -g '!scripts/tests/compliance-grep.test.sh'
      -g '!node_modules/**'
      -g '!api/node_modules/**'
      -g '!**/.venv/**'
      -g '!**/.mypy_cache/**'
      -g '!**/.pytest_cache/**'
      -g '!**/.ruff_cache/**'
      -g '!**/__pycache__/**'
    )
    [[ -z "$case_flag" ]] || args+=("$case_flag")
    [[ -z "$exempt" ]] || args+=(-g "!$exempt")
    "$rg_bin" "${args[@]}" "$pattern" "$target" || status=$?
  else
    local gargs=(-rnE
      --exclude-dir=fixtures
      --exclude-dir=node_modules
      --exclude-dir=.venv
      --exclude-dir=.mypy_cache
      --exclude-dir=.pytest_cache
      --exclude-dir=.ruff_cache
      --exclude-dir=__pycache__
      --exclude='*.md'
      --exclude='compliance-grep.sh'
      --exclude='compliance-grep.test.sh'
    )
    [[ -z "$case_flag" ]] || gargs+=("$case_flag")
    [[ -z "$exempt" ]] || gargs+=(--exclude="$(basename "$exempt")")
    grep "${gargs[@]}" "$pattern" "$target" || status=$?
  fi

  case $status in
    0)
      echo "FORBIDDEN ($label)" >&2
      fail=1
      ;;
    1) ;;
    *)
      echo "compliance-grep: search tool failed ($label)" >&2
      fail=1
      ;;
  esac
}

# R1: Zero Google Maps / Places scraping or API usage.
forbid 'maps\.googleapis\.com|places\.googleapis\.com|maps\.google\.' . 'Google Maps/Places, R1'

# R2: Zero YouTube search.list (100 units/call); use 1-unit playlistItems.list + videos.list only.
forbid 'search\.list|/youtube/v3/search|search\(\s*part=' . 'YouTube search.list, R2'
forbid '\.search\(' workers 'YouTube search in workers, R2'

# R4: Zero raw Wikimedia Commons hotlinks; serve only HMAC-signed imgproxy URLs backed by Garage S3.
# Exempt vendored types.ts (its JSDoc comment explicitly documents "never a raw upload.wikimedia.org hotlink").
forbid 'upload\.wikimedia\.org' . 'Wikimedia hotlink, R4' '' 'types.ts'

# Stack policy: Garage S3 (not MinIO CE) and Valkey (not Redis).
forbid '(^|[^a-zA-Z0-9_])minio([^a-zA-Z0-9_]|$)' . 'Forbidden legacy dependency: MinIO (use Garage S3)' -i
forbid '(^|[^a-zA-Z0-9_])(io)?redis([^a-zA-Z0-9_]|$)' . 'Forbidden legacy dependency: Redis (use Valkey)' -i

# Security: No hardcoded fallback defaults for secrets in shell/compose files.
forbid '(IMGPROXY_KEY|IMGPROXY_SALT|S3_SECRET_KEY|ADMIN_PASSWORD|RPC_SECRET):-' . 'Hardcoded secret default'

exit "$fail"
