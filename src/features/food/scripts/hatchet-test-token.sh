#!/usr/bin/env bash
# Prints a worker API token of the Hatchet-lite in docker-compose.hatchet-test.yml, which must be up.
set -euo pipefail
cd "$(dirname "$0")/.."            # src/features/food
# The tenant that Hatchet-lite creates on first start.
tenant=707d0855-80ab-4e1f-a156-f1c4546cbf52
docker compose -f docker-compose.hatchet-test.yml exec -T hatchet-lite \
  /hatchet-admin token create --config /config --tenant-id "$tenant" | tail -n 1
