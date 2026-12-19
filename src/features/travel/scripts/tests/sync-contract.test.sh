#!/usr/bin/env bash
# Vendored contract drift tests for sync-contract.sh.
# Each case works on a throwaway temp copy of the vendored files and contract checkout.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [[ -n "${CONTRACT_DIR:-}" ]]; then
  real_contract=$(cd "$CONTRACT_DIR" && pwd) || exit 1
elif [[ -n "${DOCS_DIR:-}" ]]; then
  real_contract=$(cd "$DOCS_DIR/contracts/travel_map" && pwd) || exit 1
elif [[ -d "../../../../Docs/contracts/travel_map" ]]; then
  real_contract=$(cd "../../../../Docs/contracts/travel_map" && pwd) || exit 1
else
  # Standalone checkout (e.g. GitHub Actions without sibling Docs repo):
  # synthesize a seed contract directory from the verified vendored files.
  real_contract="$work/seed_contract"
  mkdir -p "$real_contract/mocks" || exit 1
  cp types.ts "$real_contract/types.ts" || exit 1
  cp testdata/contract_mocks/*.json "$real_contract/mocks/" || exit 1
fi

failures=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1"; echo "$out" | head -20; failures=$((failures + 1)); }

fresh() {
  rm -rf "$work/travel" "$work/contract"
  mkdir -p "$work/travel/scripts" "$work/travel/testdata" "$work/contract"
  cp scripts/sync-contract.sh "$work/travel/scripts/"
  cp types.ts contract.lock "$work/travel/"
  cp -r testdata/contract_mocks "$work/travel/testdata/"
  cp -r "$real_contract/types.ts" "$real_contract/mocks" "$work/contract/"
}

check() {
  out=$(CONTRACT_DIR="$work/contract" bash "$work/travel/scripts/sync-contract.sh" --check 2>&1)
  status=$?
}

# c1: one changed character in the vendored types fails with a unified diff.
fresh
sed -i '0,/travel_poi/s//travel_pox/' "$work/travel/types.ts"
check
if [[ $status -eq 1 && "$out" == *$'\n@@ '* && "$out" == *'+'*travel_pox* && "$out" == *'-'*travel_poi* ]]; then
  pass "c1 one-character edit to vendored types.ts exits 1 with a unified diff"
else
  fail "c1 expected exit 1 and a unified diff, got exit $status"
fi

# c2: untouched copy passes.
fresh
check
if [[ $status -eq 0 ]]; then
  pass "c2 vendored files matching the contract and contract.lock pass"
else
  fail "c2 expected exit 0, got exit $status"
fi

# c3: file matches contract but not contract.lock.
fresh
sed -i '0,/travel_poi/s//travel_pox/' "$work/travel/types.ts"
cp "$work/travel/types.ts" "$work/contract/types.ts"
check
if [[ $status -eq 1 && "$out" == *"types.ts"*"contract.lock"* ]]; then
  pass "c3 sha256 differing from contract.lock exits 1 and names the file"
else
  fail "c3 expected exit 1 naming types.ts and contract.lock, got exit $status"
fi

# c4: mock added to or removed from the contract is drift.
fresh
echo '{}' >"$work/contract/mocks/travel_new.json"
check
if [[ $status -eq 1 && "$out" == *travel_new.json* ]]; then
  pass "c4a mock existing only in contract exits 1"
else
  fail "c4a expected exit 1 naming travel_new.json, got exit $status"
fi

fresh
rm "$work/contract/mocks/travel_pin_detail_minimal.json"
check
if [[ $status -eq 1 && "$out" == *travel_pin_detail_minimal.json* && "$out" == *$'\n@@ '* ]]; then
  pass "c4b mock existing only in vendored copy exits 1 with a unified diff"
else
  fail "c4b expected exit 1 with a diff, got exit $status"
fi

# c5: running without --check repairs every kind of drift.
fresh
sed -i '0,/travel_poi/s//travel_pox/' "$work/travel/types.ts"
echo '{}' >"$work/contract/mocks/travel_new.json"
rm "$work/contract/mocks/travel_pin_detail_minimal.json"
out=$(CONTRACT_DIR="$work/contract" bash "$work/travel/scripts/sync-contract.sh" 2>&1)
check
if [[ $status -eq 0 && -f "$work/travel/testdata/contract_mocks/travel_new.json" &&
  ! -e "$work/travel/testdata/contract_mocks/travel_pin_detail_minimal.json" ]]; then
  pass "c5 sync copies new mocks, drops removed ones, and leaves --check green"
else
  fail "c5 expected a clean check after sync, got exit $status"
fi

# c6: lock-only mode (CI without sibling Docs checkout) still verifies contract.lock hashes.
fresh
out=$(env -u CONTRACT_DIR -u DOCS_DIR bash "$work/travel/scripts/sync-contract.sh" --check 2>&1)
status=$?
if [[ $status -eq 0 ]]; then
  pass "c6a lock-only --check passes without sibling Docs checkout"
else
  fail "c6a expected exit 0 in lock-only mode, got exit $status"
fi

sed -i '0,/travel_poi/s//travel_pox/' "$work/travel/types.ts"
out=$(env -u CONTRACT_DIR -u DOCS_DIR bash "$work/travel/scripts/sync-contract.sh" --check 2>&1)
status=$?
if [[ $status -eq 1 && "$out" == *"types.ts"*"contract.lock"* ]]; then
  pass "c6b lock-only --check fails on tampered vendored file"
else
  fail "c6b expected exit 1 on tampered vendored file, got exit $status"
fi

exit $((failures > 0))
