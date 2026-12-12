#!/usr/bin/env bash
# Compliance grep tests for compliance-grep.sh.
# Planted strings are assembled dynamically at run time so this test file never trips the check.
set -uo pipefail
script=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/compliance-grep.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

failures=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1"; echo "$out" | head -20; failures=$((failures + 1)); }

fresh() {
  rm -rf "$work/travel"
  mkdir -p "$work/travel/scripts" "$work/travel/api" "$work/travel/workers"
  cp "$script" "$work/travel/scripts/"
  echo "export const ok = true;" >"$work/travel/api/app.ts"
}

check() {
  out=$(bash "$work/travel/scripts/compliance-grep.sh" 2>&1)
  status=$?
}

# c1: clean tree passes.
fresh
check
if [[ $status -eq 0 ]]; then
  pass "c1 clean tree without forbidden patterns passes"
else
  fail "c1 expected exit 0, got exit $status"
fi

# c2: Google Maps/Places URL fails.
fresh
printf 'const url = "https://maps.%s.com/maps/api/place";\n' googleapis >"$work/travel/api/map.ts"
check
if [[ $status -eq 1 && "$out" == *"Google Maps/Places"* ]]; then
  pass "c2 Google Maps/Places URL exits 1"
else
  fail "c2 expected exit 1 for Google Maps/Places, got exit $status"
fi

# c3: YouTube search.list fails.
for planted in "youtube.%s().list()" "URL = '/youtube/v3/%s'" "# calls %s.list" "client.%s(part='snippet')"; do
  fresh
  # shellcheck disable=SC2059
  printf "$planted\n" search >"$work/travel/workers/yt.py"
  check
  if [[ $status -eq 1 && "$out" == *"YouTube search"* ]]; then
    pass "c3 YouTube forbidden pattern fails: ${planted/\%s/search}"
  else
    fail "c3 expected exit 1 for '$planted', got exit $status"
  fi
done

# c4: raw Wikimedia Commons hotlink fails.
fresh
printf 'const img = "https://upload.%s.org/wikipedia/commons/a/a9/Example.jpg";\n' wikimedia >"$work/travel/api/photo.ts"
check
if [[ $status -eq 1 && "$out" == *"Wikimedia hotlink"* ]]; then
  pass "c4 raw Wikimedia Commons hotlink exits 1"
else
  fail "c4 expected exit 1 for Wikimedia hotlink, got exit $status"
fi

# c5: legacy MinIO dependency fails.
fresh
printf 'image: %s/%s:latest\n' minio minio >"$work/travel/docker-compose.yml"
check
if [[ $status -eq 1 && "$out" == *"MinIO"* ]]; then
  pass "c5 legacy MinIO dependency exits 1"
else
  fail "c5 expected exit 1 for MinIO, got exit $status"
fi

# c6: legacy Redis dependency fails.
fresh
printf 'import %s from "io%s";\n' Redis redis >"$work/travel/api/cache.ts"
check
if [[ $status -eq 1 && "$out" == *"Redis"* ]]; then
  pass "c6 legacy Redis dependency exits 1"
else
  fail "c6 expected exit 1 for Redis, got exit $status"
fi

# c7: hardcoded secret default fails.
fresh
printf 'KEY=${IMGPROXY_%s:-dev}\n' KEY >"$work/travel/scripts/dev.sh"
check
if [[ $status -eq 1 && "$out" == *"Hardcoded secret default"* ]]; then
  pass "c7 hardcoded secret default exits 1"
else
  fail "c7 expected exit 1 for hardcoded secret default, got exit $status"
fi

# c8: missing explicit RIPGREP fails closed.
fresh
out=$(RIPGREP=ripgrep-that-is-not-installed bash "$work/travel/scripts/compliance-grep.sh" 2>&1)
status=$?
if [[ $status -ne 0 ]]; then
  pass "c8 missing explicit RIPGREP fails closed"
else
  fail "c8 expected non-zero exit when RIPGREP is missing, got exit 0"
fi

# c9: fixture files under tests/fixtures/ are exempt.
fresh
mkdir -p "$work/travel/api/tests/fixtures"
printf 'const bad = "https://upload.%s.org/fixture.jpg";\n' wikimedia >"$work/travel/api/tests/fixtures/bad_url.ts"
check
if [[ $status -eq 0 ]]; then
  pass "c9 fixture files under tests/fixtures/ are exempt"
else
  fail "c9 expected exit 0 for fixture exemption, got exit $status"
fi

exit $((failures > 0))
