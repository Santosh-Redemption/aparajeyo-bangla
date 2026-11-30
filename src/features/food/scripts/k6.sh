#!/usr/bin/env bash
# k6 at the one version every load check uses (Guide §10.1), in Docker on the host network, so that
# an API on 127.0.0.1 is reachable. The arguments go to k6. perf/k6 is mounted at /perf/k6, read-only,
# and k6 runs in /perf:
#   scripts/k6.sh run -e MODE=warm k6/food.js
# K6_DIR mounts another directory there instead. On Windows with Docker only inside WSL, it runs
# there.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/stack.sh
reexec_in_wsl scripts/k6.sh "$@"

exec docker run --rm --network host -v "$(realpath "${K6_DIR:-perf/k6}"):/perf/k6:ro" -w /perf \
  grafana/k6:1.3.0 "$@"
