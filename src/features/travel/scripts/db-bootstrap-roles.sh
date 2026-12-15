#!/usr/bin/env bash
# Enables login for the least-privilege roles of Travel migration 0002.
# Passwords are provided strictly via environment variables, never committed to migrations.
set -euo pipefail
read -r -a psql_cmd <<<"${PSQL:-psql}"
"${psql_cmd[@]}" "${DATABASE_URL_OWNER:?required}" -v ON_ERROR_STOP=1 \
  -v api_pw="${TRAVEL_API_DB_PASSWORD:?required}" \
  -v worker_pw="${TRAVEL_WORKER_DB_PASSWORD:?required}" \
  -v directus_pw="${DIRECTUS_TRAVEL_DB_PASSWORD:?required}" <<'SQL'
ALTER ROLE travel_api      WITH LOGIN PASSWORD :'api_pw';
ALTER ROLE travel_worker   WITH LOGIN PASSWORD :'worker_pw';
ALTER ROLE directus_travel WITH LOGIN PASSWORD :'directus_pw';
SQL
