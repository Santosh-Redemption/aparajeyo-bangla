#!/usr/bin/env bash
# `docker compose` for the CI stack (docker-compose.ci.yml). The first run writes random secrets to
# .env.ci.local. On Windows with Docker only inside WSL, it runs there.
#
#   scripts/ci-compose.sh up -d --build --wait food-api
#   scripts/ci-compose.sh down -v
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/stack.sh
reexec_in_wsl scripts/ci-compose.sh "$@"

env_file=.env.ci.local
if [[ ! -f $env_file ]]; then
  command -v openssl >/dev/null || { echo "ci-compose: openssl is required" >&2; exit 2; }
  write_stack_env
fi

# env -i: an exported variable of the caller must not override the files.
exec env -i PATH="$PATH" HOME="${HOME:-/tmp}" ${DOCKER_HOST:+DOCKER_HOST="$DOCKER_HOST"} \
  docker compose --env-file .env.ci --env-file "$env_file" \
  -f docker-compose.yml -f docker-compose.ci.yml "$@"
