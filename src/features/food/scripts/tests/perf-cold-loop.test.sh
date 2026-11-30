#!/usr/bin/env bash
# perf-cold-loop.sh (Guide Appendix F.5). k6 and the cache flush are stand-ins: no services.
set -uo pipefail
loop=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/perf-cold-loop.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

failures=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1"; echo "$out" | tail -20; failures=$((failures + 1)); }

cat >"$work/flush" <<'FLUSH'
#!/usr/bin/env bash
echo flush >>"$(dirname "$0")/calls"
FLUSH

# A run that logs what food.js logs. Run N reads line N of samples.<scenario>: "status cache ms".
cat >"$work/k6" <<'K6'
#!/usr/bin/env bash
dir=$(dirname "$0")
echo "k6 $*" >>"$dir/calls"
run=$(grep -c '^k6 ' "$dir/calls")
for scenario in featured dhaka; do
  sample=$(sed -n "${run}p" "$dir/samples.$scenario")
  [[ -z $sample ]] ||
    echo "time=\"2026-11-30T00:00:00Z\" level=info msg=\"sample $scenario $sample\" source=console" >&2
done
[[ $run -ne ${K6_FAILS_ON:-0} ]]
K6
chmod +x "$work/flush" "$work/k6"

samples() { # scenario, count, "status cache ms"
  for _ in $(seq 1 "$2"); do echo "$3"; done >>"$work/samples.$1"
}

reset() { rm -f "$work/calls" "$work"/samples.*; touch "$work/samples.featured" "$work/samples.dhaka"; }

run_loop() {
  out=$(K6="$work/k6" FLUSH="$work/flush" bash "$loop" 2>&1)
  status=$?
}

reset
samples featured 19 "200 MISS 100"
samples featured 1 "200 MISS 900"
samples dhaka 20 "200 MISS 50"
run_loop
if [[ $status -eq 0 && $out == *"featured: p95 140.0 ms over 20 cold runs"* &&
  $out == *"dhaka: p95 50.0 ms over 20 cold runs"* ]]; then
  pass "c1 reports the p95 of 20 runs, which one slow run does not break"
else
  fail "c1 expected a pass with p95 140.0 and 50.0, got exit $status"
fi

if [[ $(awk '{print $1}' "$work/calls" | paste -sd' ' -) == "$(printf 'flush k6 %.0s' {1..20} | sed 's/ $//')" &&
  $(grep -c -- '-e MODE=cold -e SCENARIOS=featured,dhaka -e SAMPLES=1 .*k6/food.js' "$work/calls") -eq 20 ]]; then
  pass "c2 flushes the cache before each of the 20 cold runs"
else
  fail "c2 expected 20 pairs of a flush and a cold run"
  head -4 "$work/calls"
fi

reset
samples featured 18 "200 MISS 100"
samples featured 2 "200 MISS 900"
samples dhaka 20 "200 MISS 50"
run_loop
if [[ $status -ne 0 && $out == *"featured: p95 900.0 ms"* && $out == *"dhaka: p95 50.0 ms"* ]]; then
  pass "c3 fails when the p95 reaches 400 ms, and still reports every scenario"
else
  fail "c3 expected a failure with p95 900.0, got exit $status"
fi

reset
samples featured 20 "200 MISS 400"
samples dhaka 20 "200 MISS 50"
run_loop
if [[ $status -ne 0 ]]; then pass "c4 400 ms is not under the budget"; else fail "c4 passed at 400 ms"; fi

for bad in "500 MISS 10" "200 HIT 10"; do
  reset
  samples featured 19 "200 MISS 100"
  samples featured 1 "$bad"
  samples dhaka 20 "200 MISS 50"
  run_loop
  if [[ $status -ne 0 ]]; then
    pass "c5 a sample '$bad' is not a cold success"
  else
    fail "c5 passed with a sample '$bad'"
  fi
done

reset
samples featured 20 "200 MISS 100"
samples dhaka 19 "200 MISS 50"
run_loop
if [[ $status -ne 0 && $out == *"dhaka: 19 samples, expected 20"* ]]; then
  pass "c6 a run without its sample fails the loop"
else
  fail "c6 expected a missing sample to fail, got exit $status"
fi

reset
samples featured 20 "200 MISS 100"
samples dhaka 20 "200 MISS 50"
out=$(K6_FAILS_ON=3 K6="$work/k6" FLUSH="$work/flush" bash "$loop" 2>&1)
status=$?
if [[ $status -ne 0 && $(grep -c '^k6 ' "$work/calls") -eq 3 ]]; then
  pass "c7 a k6 run that fails stops the loop"
else
  fail "c7 expected to stop after the third run, got exit $status"
fi

exit $((failures > 0))
