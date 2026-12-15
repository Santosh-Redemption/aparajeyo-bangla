#!/usr/bin/env bash
# Bootstraps the disposable single-node Garage S3 instance in docker-compose.media.test.yml:
# layout assignment, test S3 key import, travel-media bucket creation, and read/write grants.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

COMPOSE_FILE="${GARAGE_COMPOSE_FILE:-docker-compose.media.test.yml}"
BUCKET="${TRAVEL_TEST_S3_BUCKET:-travel-media}"
KEY_NAME="${TRAVEL_TEST_GARAGE_KEY_NAME:-travel-test}"
KEY_ID="${TRAVEL_TEST_S3_ACCESS_KEY_ID:-GK0102030405060708090a0b0c}"
SECRET_KEY="${TRAVEL_TEST_S3_SECRET:-1112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f30}"

garage() {
  MSYS_NO_PATHCONV=1 docker compose -f "$COMPOSE_FILE" exec -T garage /garage "$@" </dev/null
}

layout_out="$(garage layout show)"
if grep -q '^Current cluster layout version: 0$' <<<"$layout_out"; then
  node_full="$(garage node id -q)"
  node_id="${node_full%%@*}"
  garage layout assign -z dc1 -c 100M "$node_id" >/dev/null
  garage layout apply --version 1 >/dev/null
fi

if ! garage key list | grep -qE "(^|[[:space:]])${KEY_ID}([[:space:]]|$)"; then
  garage key import --yes -n "$KEY_NAME" "$KEY_ID" "$SECRET_KEY" >/dev/null
fi

if ! garage bucket list | grep -qE "(^|[[:space:]])${BUCKET}([[:space:]]|$)"; then
  garage bucket create "$BUCKET" >/dev/null
fi

garage bucket allow --read --write "$BUCKET" --key "$KEY_ID" >/dev/null
echo "garage bootstrap: ok (bucket=$BUCKET, key_id=$KEY_ID)"
