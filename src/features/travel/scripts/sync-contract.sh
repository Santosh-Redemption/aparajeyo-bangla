#!/usr/bin/env bash
# Vendors the Travel <-> Map contract from Docs/contracts/travel_map/.
# The only way types.ts and testdata/contract_mocks/*.json change is by editing
# the contract in Docs and running this script.
#
#   sync-contract.sh          copy types.ts and mocks (LF-normalized) and write contract.lock
#   sync-contract.sh --check  verify contract.lock hashes and (when Docs is present) byte parity
#
# Contract lookup order:
#   1. CONTRACT_DIR (points directly to contracts/travel_map)
#   2. DOCS_DIR     (uses $DOCS_DIR/contracts/travel_map)
#   3. ../../../../Docs/contracts/travel_map (sibling Docs checkout)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

explicit_contract=0
if [[ -n "${CONTRACT_DIR:-}" ]]; then
  contract="$CONTRACT_DIR"
  explicit_contract=1
elif [[ -n "${DOCS_DIR:-}" ]]; then
  contract="$DOCS_DIR/contracts/travel_map"
  explicit_contract=1
else
  contract="../../../../Docs/contracts/travel_map"
fi

vendored_mocks="testdata/contract_mocks"

source_of() {
  case "$1" in
    "$vendored_mocks"/*) echo "$contract/mocks/${1##*/}" ;;
    *) echo "$contract/$1" ;;
  esac
}

sha() {
  sha256sum <"$1" | awk '{ print $1 }'
}

copy_lf() {
  tr -d '\r' <"$1" >"$2"
}

case "${1:-}" in
  "")
    if [[ ! -f "$contract/types.ts" ]]; then
      echo "sync-contract: no contract at $contract (set CONTRACT_DIR or DOCS_DIR)" >&2
      exit 2
    fi
    rm -rf "$vendored_mocks"
    mkdir -p "$vendored_mocks"
    copy_lf "$contract/types.ts" "types.ts"

    shopt -s nullglob
    mock_sources=("$contract"/mocks/*.json)
    shopt -u nullglob
    if [[ ${#mock_sources[@]} -eq 0 ]]; then
      echo "sync-contract: no mock JSON files found in $contract/mocks" >&2
      exit 2
    fi
    for src in "${mock_sources[@]}"; do
      copy_lf "$src" "$vendored_mocks/$(basename "$src")"
    done

    {
      echo "$(sha "types.ts")  types.ts"
      while IFS= read -r file; do
        [[ -n "$file" ]] || continue
        echo "$(sha "$file")  $file"
      done < <(LC_ALL=C printf '%s\n' "$vendored_mocks"/*.json | LC_ALL=C sort)
    } >contract.lock

    echo "sync-contract: vendored $(wc -l <contract.lock | tr -d ' ') files"
    ;;

  --check)
    if [[ ! -f contract.lock ]]; then
      echo "sync-contract: missing contract.lock" >&2
      exit 1
    fi

    has_contract=0
    if [[ -f "$contract/types.ts" ]]; then
      has_contract=1
    elif [[ $explicit_contract -eq 1 ]]; then
      echo "sync-contract: no contract at $contract (set CONTRACT_DIR or DOCS_DIR)" >&2
      exit 2
    fi

    tmp_dir=$(mktemp -d)
    trap 'rm -rf "$tmp_dir"' EXIT

    failed=0
    files=$({
      echo "types.ts"
      shopt -s nullglob
      if [[ $has_contract -eq 1 ]]; then
        for mock in "$contract"/mocks/*.json; do
          echo "$vendored_mocks/$(basename "$mock")"
        done
      fi
      for mock in "$vendored_mocks"/*.json; do
        echo "$vendored_mocks/$(basename "$mock")"
      done
      shopt -u nullglob
      awk '{ print $2 }' contract.lock | tr -d '\r'
    } | LC_ALL=C sort -u)

    while IFS= read -r file; do
      [[ -n "$file" ]] || continue

      if [[ $has_contract -eq 1 ]]; then
        src=$(source_of "$file")
        if [[ -f "$src" ]]; then
          norm_src="$tmp_dir/src_$(basename "$file")"
          copy_lf "$src" "$norm_src"
          if [[ ! -f "$file" ]] || ! cmp -s "$norm_src" "$file"; then
            diff -uN --label "$src" --label "$file" "$norm_src" "$file" || true
            failed=1
          fi
        else
          # Source was removed from contract but still exists vendored or in lock.
          if [[ -f "$file" ]]; then
            diff -uN --label "$src" --label "$file" /dev/null "$file" || true
          else
            echo "sync-contract: $file is listed in contract.lock but missing in contract and vendored copy" >&2
          fi
          failed=1
        fi
      fi

      locked=$(awk -v f="$file" '{ gsub(/\r$/, ""); if ($2 == f) print $1 }' contract.lock)
      if [[ -z "$locked" || ! -f "$file" || "$locked" != "$(sha "$file")" ]]; then
        echo "sync-contract: the sha256 of $file differs from contract.lock" >&2
        failed=1
      fi
    done <<<"$files"

    exit "$failed"
    ;;

  *)
    echo "usage: sync-contract.sh [--check]" >&2
    exit 2
    ;;
esac
