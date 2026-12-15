#!/usr/bin/env bash
# Disposable PostGIS migration verification for Travel:
#   bootstrap Food baseline -> Travel up -> Travel rollback-all (assert clean teardown) -> Travel up again.
set -euo pipefail
export MSYS_NO_PATHCONV=1

cd "$(dirname "${BASH_SOURCE[0]}")/.."
image="postgis/postgis:17-3.5"

bun_bin=${BUN:-bun}
if ! command -v "$bun_bin" >/dev/null 2>&1; then
  if [[ -x "/c/Users/${USERNAME:-}/.bun/bin/bun.exe" ]]; then
    bun_bin="/c/Users/${USERNAME:-}/.bun/bin/bun.exe"
  elif [[ -x "${HOME:-}/.bun/bin/bun" ]]; then
    bun_bin="${HOME}/.bun/bin/bun"
  elif [[ -x "${HOME:-}/.bun/bin/bun.exe" ]]; then
    bun_bin="${HOME}/.bun/bin/bun.exe"
  else
    echo "test-migrations: bun is not installed" >&2
    exit 2
  fi
fi

command -v docker >/dev/null 2>&1 || { echo "test-migrations: docker is not installed" >&2; exit 2; }

container=$(docker run -d --rm -e POSTGRES_USER=travel -e POSTGRES_DB=travel_migrations -e POSTGRES_HOST_AUTH_METHOD=trust \
  -p 127.0.0.1::5432 "$image")
trap 'docker rm -f "$container" >/dev/null 2>&1 || true' EXIT

for ((attempt = 1; ; attempt++)); do
  docker exec "$container" pg_isready -h 127.0.0.1 -U travel -d travel_migrations >/dev/null 2>&1 && break
  if ((attempt >= 60)); then
    echo "test-migrations: PostgreSQL did not start in time" >&2
    exit 1
  fi
  sleep 1
done

address=$(docker port "$container" 5432/tcp | head -n1 | tr -d '\r')
db_url="postgresql://travel@${address}/travel_migrations?sslmode=disable"

psql_query() {
  docker exec "$container" psql -U travel -d travel_migrations -v ON_ERROR_STOP=1 -tAc "$1" | tr -d '[:space:]'
}

echo "test-migrations: bootstrap Food baseline"
"$bun_bin" run scripts/migrate.ts bootstrap-baseline "$db_url"

echo "test-migrations: travel up"
"$bun_bin" run scripts/migrate.ts up "$db_url"

echo "test-migrations: travel rollback-all"
"$bun_bin" run scripts/migrate.ts rollback-all "$db_url"

applied=$(psql_query "SELECT count(*) FROM public.travel_schema_migrations")
[[ "$applied" == "0" ]] || { echo "test-migrations: $applied travel migrations survived rollback" >&2; exit 1; }

remaining_constraints=$(psql_query "SELECT count(*) FROM pg_constraint WHERE conname LIKE 'places_travel_%'")
[[ "$remaining_constraints" == "0" ]] || { echo "test-migrations: $remaining_constraints places_travel_* constraints survived rollback" >&2; exit 1; }

remaining_indexes=$(psql_query "SELECT count(*) FROM pg_indexes WHERE indexname LIKE 'places_travel_%'")
[[ "$remaining_indexes" == "0" ]] || { echo "test-migrations: $remaining_indexes places_travel_* indexes survived rollback" >&2; exit 1; }

remaining_roles=$(psql_query "SELECT count(*) FROM pg_roles WHERE rolname IN ('travel_api', 'travel_worker', 'directus_travel')")
[[ "$remaining_roles" == "0" ]] || { echo "test-migrations: $remaining_roles travel roles survived rollback" >&2; exit 1; }

food_places=$(psql_query "SELECT to_regclass('public.places') IS NOT NULL")
[[ "$food_places" == "t" ]] || { echo "test-migrations: public.places missing after travel rollback" >&2; exit 1; }

food_stats=$(psql_query "SELECT to_regclass('ugc.place_stats') IS NOT NULL")
[[ "$food_stats" == "t" ]] || { echo "test-migrations: ugc.place_stats missing after travel rollback" >&2; exit 1; }

echo "test-migrations: travel up again"
"$bun_bin" run scripts/migrate.ts up "$db_url"

travel_count=$(find db/migrations -maxdepth 1 -name '*.sql' | wc -l | tr -d '[:space:]')
applied_after=$(psql_query "SELECT count(*) FROM public.travel_schema_migrations")
[[ "$applied_after" == "$travel_count" ]] || { echo "test-migrations: expected $travel_count applied migrations, got $applied_after" >&2; exit 1; }

echo "test-migrations: ok (${travel_count} Travel migrations verified across up -> rollback-all -> up)"
