#!/usr/bin/env bash
# The load gate of Guide §10.1 and Slice 4.9, as k6 itself reads perf/k6/food.js. Needs Docker; on
# Windows with Docker only inside WSL, it runs there.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
source scripts/lib/stack.sh
reexec_in_wsl scripts/tests/k6-scenarios.test.sh "$@"

work=$(mktemp -d)
server=
trap 'rm -rf "$work"; [[ -z $server ]] || kill "$server"' EXIT
mkdir "$work/k6"
cp perf/k6/food.js "$work/k6/"
# What load-perf-dataset.sh writes, in the sizes it writes.
python3 - "$work/k6" <<'PY'
import json, sys
json.dump([str(n) for n in range(500)], open(f"{sys.argv[1]}/detail_ids.json", "w"))
json.dump([[n, 23, n + 1, 24] for n in range(200)], open(f"{sys.argv[1]}/bboxes.json", "w"))
PY
chmod -R a+rX "$work" # k6 runs as its own user
k6() { K6_DIR="$work/k6" bash scripts/k6.sh "$@"; }
# On a fresh runner the first `docker run` pulls the image and writes its progress to stderr. Pull it
# here, once, so that no run below mixes that into the output it parses.
image=$(grep -o 'grafana/k6:[0-9.]*' scripts/k6.sh)
docker pull --quiet "$image" >/dev/null || { echo "cannot pull $image" >&2; exit 1; }

failures=0
check() { # title, expected options as JSON, k6 inspect arguments...
  local title=$1 expected=$2
  shift 2
  if out=$(k6 inspect "$@" k6/food.js 2>"$work/stderr") &&
    why=$(python3 - "$expected" "$out" 2>&1 <<'PY'
import json, sys
expected, options = json.loads(sys.argv[1]), json.loads(sys.argv[2])
scenarios = {}
for name, s in options["scenarios"].items():
    keys = ("executor", "rate", "duration", "iterations", "startTime", "exec")
    scenarios[name] = {k: s[k] for k in keys if s.get(k) is not None}
actual = {"scenarios": scenarios, "thresholds": options["thresholds"]}
for part in actual:
    if actual[part] != expected[part]:
        sys.exit(f"{part}: expected {expected[part]}\n{part}: actual   {actual[part]}")
PY
    ); then
    echo "ok   - $title"
  else
    echo "FAIL - $title"
    echo "${why:-$out$(<"$work/stderr")}" | head -20
    failures=$((failures + 1))
  fi
}

warm='{
 "scenarios": {
  "featured": {"executor": "constant-arrival-rate", "rate": 50, "duration": "3m0s", "exec": "featured"},
  "dhaka": {"executor": "constant-arrival-rate", "rate": 50, "duration": "3m0s", "exec": "dhaka"},
  "bbox": {"executor": "constant-arrival-rate", "rate": 50, "duration": "3m0s", "exec": "bbox"},
  "detail": {"executor": "constant-arrival-rate", "rate": 100, "duration": "3m0s", "exec": "detail"}
 },
 "thresholds": {
  "http_req_duration{scenario:featured}": ["p(95)<400"],
  "http_req_duration{scenario:dhaka}": ["p(95)<400"],
  "http_req_duration{scenario:bbox}": ["p(95)<400"],
  "http_req_duration{scenario:detail}": ["p(95)<400"],
  "http_reqs{scenario:featured}": ["count>0"],
  "http_reqs{scenario:dhaka}": ["count>0"],
  "http_reqs{scenario:bbox}": ["count>0"],
  "http_reqs{scenario:detail}": ["count>0"],
  "http_req_failed": ["rate<0.001"],
  "checks": ["rate>0.999"]
 }
}'
check "c1 warm mode runs all four scenarios at their rates, each with its budget" "$warm" -e MODE=warm

cold='{
 "scenarios": {
  "featured": {"executor": "shared-iterations", "iterations": 1, "startTime": "0s", "exec": "featured"},
  "dhaka": {"executor": "shared-iterations", "iterations": 1, "startTime": "3s", "exec": "dhaka"},
  "bbox": {"executor": "shared-iterations", "iterations": 200, "startTime": "6s", "exec": "bbox"},
  "detail": {"executor": "shared-iterations", "iterations": 500, "startTime": "20s", "exec": "detail"}
 },
 "thresholds": {
  "http_req_duration{scenario:featured}": ["p(95)<400"],
  "http_req_duration{scenario:dhaka}": ["p(95)<400"],
  "http_req_duration{scenario:bbox}": ["p(95)<400"],
  "http_req_duration{scenario:detail}": ["p(95)<400"],
  "http_reqs{scenario:featured}": ["count>=1"],
  "http_reqs{scenario:dhaka}": ["count>=1"],
  "http_reqs{scenario:bbox}": ["count>=200"],
  "http_reqs{scenario:detail}": ["count>=500"],
  "http_req_failed": ["rate<0.001"],
  "checks": ["rate>0.999"]
 }
}'
check "c2 cold mode requests every input once, and fails if any is left out" "$cold" -e MODE=cold

only='{
 "scenarios": {
  "featured": {"executor": "shared-iterations", "iterations": 1, "startTime": "0s", "exec": "featured"},
  "dhaka": {"executor": "shared-iterations", "iterations": 1, "startTime": "3s", "exec": "dhaka"}
 },
 "thresholds": {
  "http_req_duration{scenario:featured}": ["p(95)<400"],
  "http_req_duration{scenario:dhaka}": ["p(95)<400"],
  "http_reqs{scenario:featured}": ["count>=1"],
  "http_reqs{scenario:dhaka}": ["count>=1"],
  "http_req_failed": ["rate<0.001"],
  "checks": ["rate>0.999"]
 }
}'
check "c3 SCENARIOS narrows a run to the ones perf-cold-loop.sh repeats" "$only" \
  -e MODE=cold -e SCENARIOS=featured,dhaka

for wrong in MODE=cld SCENARIOS=featured,dakha; do
  if out=$(k6 inspect -e "$wrong" k6/food.js 2>&1); then
    echo "FAIL - c4 a typo ($wrong) must not run a smaller gate"
    failures=$((failures + 1))
  else
    echo "ok   - c4 a typo ($wrong) is refused"
  fi
done

# A stand-in API that writes down every path it is asked for.
cat >"$work/stub.py" <<'PY'
import http.server, sys

log = open(sys.argv[1], "a", buffering=1)


class Stub(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        log.write(self.path + "\n")
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Stub)
print(server.server_port, flush=True)
server.serve_forever()
PY
python3 -I "$work/stub.py" "$work/paths" >"$work/port" &
server=$!
for _ in $(seq 1 50); do
  [[ -s "$work/port" ]] && break
  sleep 0.1
done

out=$(k6 run --quiet --no-thresholds -e MODE=cold -e "FOOD_API_BASE_URL=http://127.0.0.1:$(cat "$work/port")" \
  k6/food.js 2>&1) # no thresholds: how fast the stand-in answers is not under test
status=$?
asked=$(wc -l <"$work/paths")
distinct=$(sort -u "$work/paths" | wc -l)
# featured 1, dhaka 1, bbox 200, detail 500
if [[ $status -eq 0 && $asked -eq 702 && $distinct -eq 702 ]]; then
  echo "ok   - c5 a cold run asks for each input once, so that every request misses"
else
  echo "FAIL - c5 expected 702 distinct requests, got $distinct of $asked (k6 exit $status)"
  echo "$out" | tail -15
  failures=$((failures + 1))
fi

exit $((failures > 0))
