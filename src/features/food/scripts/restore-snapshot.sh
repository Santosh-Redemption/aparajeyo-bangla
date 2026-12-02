#!/usr/bin/env bash
# Restores a Food snapshot (`pg_dump --schema=public --no-owner --no-privileges`, gzipped) into the
# local Docker stack and checks that the API serves real pins:
#   scripts/restore-snapshot.sh <snapshot.sql.gz>
# Steps: dev-up (postgres, valkey, garage, imgproxy, food-api), replace schema public with the dump,
# re-apply the role grants of db/migrations (the dump carries none), db-bootstrap-roles.sh, flush and
# warm the Valkey cache, then GET /api/v1/pins?overlay=food must return HTTP 200 with features.
# THIS REPLACES the `public` schema of the local database. Directus' own schema is not touched.
# Overrides: FOOD_RESTORE_DB (target database, default POSTGRES_DB or aparajeyo_food),
# FOOD_RESTORE_SKIP_VERIFY=1 (skip the API check, used when the target is a scratch database).
# On Windows the stack runs in WSL: this script re-runs itself there and then keeps the VM awake.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/stack.sh

snapshot=${1:-}
[[ -n "$snapshot" && -f "$snapshot" ]] || { echo "usage: restore-snapshot.sh <snapshot.sql.gz>" >&2; exit 2; }
[[ "$snapshot" == *.sql.gz ]] || { echo "restore-snapshot: expected a .sql.gz file" >&2; exit 2; }

wsl_distro=${FOOD_WSL_DISTRO:-Ubuntu}

# Git Bash with Docker only inside WSL: run there with the snapshot path as WSL sees it.
if docker_only_in_wsl; then
  snapshot_dir=$(cd "$(dirname "$snapshot")" && pwd -W)
  drive=${snapshot_dir:0:1}
  snapshot_wsl="/mnt/${drive,,}${snapshot_dir:2}/$(basename "$snapshot")"
  wsl_dir=$(wsl_working_dir)
  MSYS_NO_PATHCONV=1 wsl.exe -d "$wsl_distro" -- env FOOD_DEV_KEEPALIVE=0 \
    ${FOOD_RESTORE_DB:+FOOD_RESTORE_DB="$FOOD_RESTORE_DB"} \
    ${FOOD_RESTORE_SKIP_VERIFY:+FOOD_RESTORE_SKIP_VERIFY="$FOOD_RESTORE_SKIP_VERIFY"} \
    bash "$wsl_dir/scripts/restore-snapshot.sh" "$snapshot_wsl"
  echo "restore-snapshot: keeping WSL awake so the containers stay up; press Ctrl+C to release" >&2
  MSYS_NO_PATHCONV=1 exec wsl.exe -d "$wsl_distro" -- sleep infinity
fi

log() { echo "restore-snapshot: $*" >&2; }

log "starting the stack"
FOOD_DEV_KEEPALIVE=0 bash scripts/dev-up.sh postgres valkey garage imgproxy food-api

get() { sed -n "s/^$1=//p" .env.local | tail -n1; }
postgres_user=$(get POSTGRES_USER); postgres_user=${postgres_user:-food}
postgres_password=$(get POSTGRES_PASSWORD)
db=${FOOD_RESTORE_DB:-$(get POSTGRES_DB)}; db=${db:-aparajeyo_food}
[[ -n "$postgres_password" ]] || { echo "restore-snapshot: POSTGRES_PASSWORD missing in .env.local" >&2; exit 1; }

env_files=(--env-file .env.local)
[[ -f .env ]] && env_files=(--env-file .env --env-file .env.local)
dc() { docker compose "${env_files[@]}" "$@"; }
psql_owner() { dc exec -T postgres psql -U "$postgres_user" -d "$db" -v ON_ERROR_STOP=1 -q "$@"; }

log "waiting for postgres"
for _ in $(seq 1 60); do dc exec -T postgres pg_isready -U "$postgres_user" -d "$db" >/dev/null 2>&1 && break; sleep 1; done
dc exec -T postgres pg_isready -U "$postgres_user" -d "$db" >/dev/null \
  || { echo "restore-snapshot: postgres is not ready (database $db)" >&2; exit 1; }

# A scratch database must exist before it can be the target. The dev API stays up for it.
if [[ -n "${FOOD_RESTORE_DB:-}" ]]; then
  dc exec -T postgres psql -U "$postgres_user" -d postgres -q -c "CREATE DATABASE \"$db\"" 2>/dev/null || true
else
  log "stopping the API so that no connection holds the schema"
  dc stop food-api >/dev/null
fi

log "replacing schema public of $db"
psql_owner <<'SQL'
DROP SCHEMA IF EXISTS public CASCADE;
DROP SCHEMA IF EXISTS osm_stage CASCADE;
CREATE SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pg_trgm  WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS postgis  WITH SCHEMA public;
SQL

log "loading $(basename "$snapshot")"
# The dump re-creates the schema and its comment, which now exist.
gzip -dc "$snapshot" \
  | grep -v -E '^(CREATE SCHEMA public;|COMMENT ON SCHEMA public IS )' \
  | sed "s/^SELECT pg_catalog.set_config('search_path', '', false);/SELECT pg_catalog.set_config('search_path', 'public', false);/" \
  | psql_owner -o /dev/null

# `--no-privileges` dropped every GRANT, so replay them from the migrations. Only role creation
# (DO blocks), CREATE SCHEMA IF NOT EXISTS and GRANT/REVOKE statements are taken from the `-- migrate:up`
# sections: the rest (tables, triggers) is already in the dump and must not run twice.
log "re-applying roles and grants"
up_section() { awk '/^-- migrate:down/{exit} up{print} /^-- migrate:up/{up=1}' "$1"; }
roles_only() {
  up_section "$1" | awk '/^DO \$\$/{keep=1} /^CREATE SCHEMA IF NOT EXISTS/{one=1}
    keep||one{print} /^END \$\$;/{keep=0} one&&/;/{one=0}'
}
grants_only() { up_section "$1" | awk '/^(GRANT|REVOKE)/{keep=1} keep{print} keep&&/;[[:space:]]*(--.*)?$/{keep=0}'; }
# Other migrations have DO blocks that fix data; only the role migrations are replayed here.
for file in db/migrations/*role*.sql; do roles_only "$file" | psql_owner; done
for file in db/migrations/*.sql; do grants_only "$file" | psql_owner; done

log "enabling role logins"
DATABASE_URL_OWNER="postgresql://$postgres_user:$postgres_password@127.0.0.1:5432/$db" \
FOOD_API_DB_PASSWORD=$(get FOOD_API_DB_PASSWORD) \
FOOD_WORKER_DB_PASSWORD=$(get FOOD_WORKER_DB_PASSWORD) \
DIRECTUS_DB_PASSWORD=$(get DIRECTUS_DB_PASSWORD) \
PSQL="docker compose ${env_files[*]} exec -T postgres psql" \
  bash scripts/db-bootstrap-roles.sh

places=$(psql_owner -Atc "SELECT count(*) FROM places WHERE is_active")
log "restored: $places active places"

if [[ "${FOOD_RESTORE_SKIP_VERIFY:-0}" == 1 ]]; then
  log "FOOD_RESTORE_SKIP_VERIFY=1: not starting the API or checking it"
  exit 0
fi

log "flushing Valkey and starting the API"
dc exec -T valkey valkey-cli FLUSHALL >/dev/null
dc up -d food-api >/dev/null

api=${FOOD_API_BASE_URL:-$(get FOOD_API_BASE_URL)}; api=${api:-http://127.0.0.1:8002}
for _ in $(seq 1 60); do curl -fs "$api/api/v1/food/health" >/dev/null 2>&1 && break; sleep 1; done
curl -fs "$api/api/v1/food/health" >/dev/null || { echo "restore-snapshot: API did not become healthy" >&2; dc logs --tail 40 food-api >&2; exit 1; }

# The warm requests are the ones the API caches: the featured set and every district.
log "warming the cache"
curl -fs "$api/api/v1/pins?overlay=food" -o /dev/null
for district in $(psql_owner -Atc "SELECT id FROM geo_districts"); do
  curl -fs "$api/api/v1/pins?overlay=food&district_id=$district" -o /dev/null || log "warm failed for $district"
done

log "verifying $api/api/v1/pins?overlay=food"
body=$(mktemp)
trap 'rm -f "$body"' EXIT
code=$(curl -s -o "$body" -w '%{http_code}' "$api/api/v1/pins?overlay=food")
count=$(grep -o '"pin_type":"food_poi"' "$body" | wc -l)
if [[ "$code" != 200 || "$count" -lt 1 ]]; then
  echo "restore-snapshot: FAILED: HTTP $code, $count pins" >&2
  exit 1
fi
log "OK: HTTP $code, $count food_poi pins in the national set, $places active places in Postgres"
