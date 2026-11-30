#!/usr/bin/env bash
# The cold latency of the featured and dhaka scenarios (Guide §10.1, Appendix F.5). Each is one
# request when cold, so their p95 is taken over 20 runs of perf/k6/food.js, with the cache flushed
# before each. Fails when a p95 is not under 400 ms, or a response was not a 200 computed afresh.
#
# Run it after scripts/load-perf-dataset.sh, with the API of the CI stack up. FOOD_API_BASE_URL is
# passed on to k6. K6 and FLUSH name stand-in programs, for the test of this script. On Windows with
# Docker only inside WSL, it runs there.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/stack.sh
[[ -n ${K6:-} ]] || reexec_in_wsl scripts/perf-cold-loop.sh "$@"

runs=20
budget_ms=400
log=$(mktemp)
trap 'rm -f "$log"' EXIT

flush() {
  if [[ -n ${FLUSH:-} ]]; then
    "$FLUSH"
  else
    bash scripts/ci-compose.sh exec -T valkey valkey-cli -n 0 FLUSHDB >/dev/null
  fi
}

k6() {
  if [[ -n ${K6:-} ]]; then
    "$K6" "$@"
  else
    docker run --rm --network host -v "$PWD/perf/k6:/perf/k6:ro" -w /perf grafana/k6:1.3.0 "$@"
  fi
}

for run in $(seq 1 "$runs"); do
  flush
  # --no-thresholds: one slow sample must not end the loop. The p95 is judged below.
  k6 run --quiet --no-thresholds -e MODE=cold -e SCENARIOS=featured,dhaka -e SAMPLES=1 \
    ${FOOD_API_BASE_URL:+-e "FOOD_API_BASE_URL=$FOOD_API_BASE_URL"} k6/food.js >>"$log" 2>&1 ||
    { echo "perf-cold-loop: k6 failed on run $run" >&2; tail -20 "$log" >&2; exit 1; }
done

failed=0
for scenario in featured dhaka; do
  # "sample <scenario> <status> <X-Cache> <ms>"
  samples=$(grep -o "sample $scenario [0-9]* [A-Za-z]* [0-9.]*" "$log" || true)
  count=$(grep -c . <<<"$samples" || true)
  if [[ $count -ne $runs ]]; then
    echo "perf-cold-loop: $scenario: $count samples, expected $runs" >&2
    failed=1
    continue
  fi
  if wrong=$(awk '$3 != 200 || $4 != "MISS"' <<<"$samples") && [[ -n $wrong ]]; then
    echo "perf-cold-loop: $scenario: not a 200 computed afresh:" >&2
    echo "$wrong" >&2
    failed=1
  fi
  # The 95th percentile as k6 computes it: interpolated between the two nearest samples.
  p95=$(awk '{ print $5 }' <<<"$samples" | sort -g | awk '
    { v[NR] = $1 }
    END {
      at = 1 + 0.95 * (NR - 1); low = int(at); high = low < NR ? low + 1 : low
      printf "%.1f", v[low] + (at - low) * (v[high] - v[low])
    }')
  echo "perf-cold-loop: $scenario: p95 $p95 ms over $runs cold runs (budget: under $budget_ms ms)"
  awk -v p95="$p95" -v budget="$budget_ms" 'BEGIN { exit !(p95 < budget) }' || failed=1
done
exit "$failed"
