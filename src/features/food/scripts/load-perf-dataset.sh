#!/usr/bin/env bash
# Builds the k6 dataset in the CI stack (Guide §10 Slice 4.1), from nothing:
#   1. starts Postgres and Valkey, applies the migrations and gives the roles their logins;
#   2. loads db/seeds/perf_dataset.sql (16,487 active food places, photos, videos) and
#      db/seeds/dev_featured.sql, then bumps the cache epoch;
#   3. writes perf/k6/detail_ids.json (500 active IDs) and perf/k6/bboxes.json (200 viewports).
# Running it again is safe. It takes no database URL on purpose: it only ever writes to the
# containers of docker-compose.ci.yml. On Windows with Docker only inside WSL, it runs there.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/stack.sh
reexec_in_wsl scripts/load-perf-dataset.sh "$@"

expected_places=16487
active="overlay_type = 'food' AND is_active AND NOT is_hidden"

ci() { bash scripts/ci-compose.sh "$@"; }
psql_db() { ci exec -T postgres psql -U food -d aparajeyo_food -v ON_ERROR_STOP=1 -q "$@"; }
query() { psql_db -tAc "$1"; }

ci up -d --wait postgres valkey
ci run --rm -T dbmate

env_file=.env.ci.local # written by the first ci-compose.sh run
DATABASE_URL_OWNER="postgresql://food:$(setting POSTGRES_PASSWORD)@127.0.0.1:5432/aparajeyo_food" \
  PSQL="bash scripts/ci-compose.sh exec -T postgres psql" \
  FOOD_API_DB_PASSWORD=$(setting FOOD_API_DB_PASSWORD) \
  FOOD_WORKER_DB_PASSWORD=$(setting FOOD_WORKER_DB_PASSWORD) \
  DIRECTUS_DB_PASSWORD=$(setting DIRECTUS_DB_PASSWORD) \
  bash scripts/db-bootstrap-roles.sh

psql_db --single-transaction <db/seeds/perf_dataset.sql
psql_db <db/seeds/dev_featured.sql
query "ANALYZE"

places=$(query "SELECT count(*) FROM places WHERE $active")
[[ $places == "$expected_places" ]] ||
  { echo "load-perf-dataset: $places active food places, expected $expected_places" >&2; exit 1; }

# Both files are ordered by a hash, so that they spread over the data and never change between runs.
mkdir -p perf/k6
query "SELECT json_agg(id) FROM (
  SELECT id FROM places WHERE $active ORDER BY md5(id::text) LIMIT 500) s" >perf/k6/detail_ids.json
# One z14 tile wide and high, centred on a place: 150 in Dhaka and 50 in Chattogram.
query "WITH centres AS (
  (SELECT eff_geom FROM places WHERE $active AND district_id = 'BD3026' ORDER BY md5(id::text) LIMIT 150)
  UNION ALL
  (SELECT eff_geom FROM places WHERE $active AND district_id = 'BD2015' ORDER BY md5(id::text) LIMIT 50)
), sized AS (
  SELECT ST_X(eff_geom) AS x, ST_Y(eff_geom) AS y,
         360.0 / 16384 / 2 AS dx, 360.0 / 16384 / 2 * cos(radians(ST_Y(eff_geom))) AS dy
  FROM centres
)
SELECT json_agg(json_build_array(round((x - dx)::numeric, 6), round((y - dy)::numeric, 6),
                                 round((x + dx)::numeric, 6), round((y + dy)::numeric, 6)))
FROM sized" >perf/k6/bboxes.json

counts=$(query "SELECT json_array_length('$(cat perf/k6/detail_ids.json)') || ' ' ||
  json_array_length('$(cat perf/k6/bboxes.json)')")
[[ $counts == "500 200" ]] ||
  { echo "load-perf-dataset: wrote $counts IDs and viewports, expected 500 200" >&2; exit 1; }

# A running API must drop what it cached before the load.
ci exec -T valkey valkey-cli -n 0 INCR food:epoch >/dev/null

query "SELECT format('load-perf-dataset: %s places, %s photos, %s videos, %s featured pins',
  $places, (SELECT count(*) FROM place_photos), (SELECT count(*) FROM youtube_videos),
  (SELECT count(*) FROM places WHERE $active AND (is_featured OR cardinality(youtube_video_ids) > 0)))"
