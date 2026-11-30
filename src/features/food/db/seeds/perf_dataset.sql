-- The synthetic dataset of the k6 runs (Guide §10.1). Loaded by scripts/load-perf-dataset.sh into
-- the disposable CI database only, as the owner role, in one transaction. Running it again changes
-- nothing.
--
--   places  16,487 active food places: 6,000 in Dhaka (BD3026), 2,000 in Chattogram (BD2015),
--           the rest spread over the other 62 districts
--   photos  2,746 rows on 2,060 places
--   videos  500 videos from 20 channels, each matched to 2 places
--
-- The district names are real (data/geo_codes.v03.json, mounted by docker-compose.ci.yml). The
-- geometry, the places and the media are made up, and every value derives from a row number, so each
-- load produces the same rows.

-- A number in [0, 1] that depends only on its argument.
CREATE FUNCTION pg_temp.unit(seed text) RETURNS double precision LANGUAGE sql IMMUTABLE AS
  $$ SELECT (('x' || substr(md5(seed), 1, 7))::bit(28)::integer) / 268435455.0 $$;

-- A version-4 shaped UUID, which the API requires of a place ID.
CREATE FUNCTION pg_temp.uuid_for(seed text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT overlay(overlay(md5(seed) placing '4' from 13) placing '8' from 17)::uuid $$;

CREATE TEMP TABLE perf_geo AS SELECT pg_read_file('/perf/geo_codes.json')::jsonb AS doc;

-- Dhaka and Chattogram sit at their real centres; the others on a grid inside the contract's bounds.
CREATE TEMP TABLE perf_districts AS
SELECT d.id, d.name_en, d.name_bn,
       CASE d.id WHEN 'BD3026' THEN 90.4062 WHEN 'BD2015' THEN 91.8215
                 ELSE 88.4 + ((d.n - 1) % 8) * 0.55 END AS lng,
       CASE d.id WHEN 'BD3026' THEN 23.8103 WHEN 'BD2015' THEN 22.3592
                 ELSE 21.4 + ((d.n - 1) / 8) * 0.6 END AS lat,
       -- Position among the 62 other districts, for sharing out their places.
       row_number() OVER (PARTITION BY d.id IN ('BD3026', 'BD2015') ORDER BY d.id) - 1 AS slot
FROM (
  SELECT e.id, e.name_en, e.name_bn, row_number() OVER (ORDER BY e.id)::integer AS n
  FROM perf_geo, jsonb_to_recordset(doc -> 'districts') AS e(id text, name_en text, name_bn text)
) d;

INSERT INTO geo_districts (id, name_en, name_bn, geom)
SELECT id, name_en, name_bn, ST_Multi(ST_MakeEnvelope(lng - 0.15, lat - 0.15, lng + 0.15, lat + 0.15, 4326))
FROM perf_districts
ON CONFLICT (id) DO NOTHING;

INSERT INTO geo_upazilas (id, district_id, name_en, name_bn, geom)
SELECT u.id, u.district_id, u.name_en, u.name_bn, d.geom
FROM perf_geo,
     jsonb_to_recordset(doc -> 'upazilas') AS u(id text, district_id text, name_en text, name_bn text)
JOIN geo_districts d ON d.id = u.district_id
ON CONFLICT (id) DO NOTHING;

CREATE TEMP TABLE perf_places AS
SELECT n, pg_temp.uuid_for('perf-place-' || n) AS id, d.id AS district_id, d.lng, d.lat
FROM generate_series(1, 16487) AS n
JOIN perf_districts d ON d.id = CASE WHEN n <= 6000 THEN 'BD3026' WHEN n <= 8000 THEN 'BD2015' END
  OR (n > 8000 AND d.id NOT IN ('BD3026', 'BD2015') AND d.slot = n % 62);
CREATE UNIQUE INDEX ON perf_places (n);

INSERT INTO places (id, overlay_type, source, source_id, district_id, upazila_id, geom,
                    name_en, name_bn, name_norm, category, cuisines, tags, source_license)
SELECT p.id, 'food',
       CASE WHEN p.n % 3 = 0 THEN 'osm' ELSE 'overture' END,
       'perf/' || p.n,
       p.district_id,
       (SELECT u.id FROM geo_upazilas u WHERE u.district_id = p.district_id ORDER BY u.id LIMIT 1),
       ST_SetSRID(ST_MakePoint(p.lng - 0.12 + 0.24 * pg_temp.unit('lng-' || p.n),
                               p.lat - 0.12 + 0.24 * pg_temp.unit('lat-' || p.n)), 4326),
       'Perf Kitchen ' || p.n,
       'পারফ রান্নাঘর ' || p.n,
       'perf kitchen ' || p.n,
       (ARRAY['restaurant','street_food','cafe','tea_stall','sweets_bakery','fast_food',
              'food_court','dessert','other'])[1 + p.n % 9],
       CASE WHEN p.n % 4 = 0 THEN ARRAY['bangladeshi', 'biryani_kacchi'] ELSE ARRAY['bangladeshi'] END,
       jsonb_build_object('addr:street', 'Road ' || p.n % 100, 'addr:city', 'Perf Town',
                          'opening_hours', 'Mo-Su 09:00-23:00', 'phone', '+8801700000000'),
       CASE WHEN p.n % 3 = 0 THEN 'ODbL-1.0' ELSE 'CDLA-Permissive-2.0' END
FROM perf_places p
ON CONFLICT (source, source_id) DO NOTHING;

-- Every 8th place has a photo, and every 24th a second one.
INSERT INTO place_photos (place_id, s3_key, sha256, source, author, license, license_url,
                          source_page_url, width, height, sort_order)
SELECT p.id, 'photos/food/' || p.id || '/' || h.sha256 || '.jpg', h.sha256, 'wikimedia',
       'Perf Author', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/',
       'https://commons.wikimedia.org/wiki/File:Perf_' || p.n || '_' || k || '.jpg',
       2048, 1536, k
FROM perf_places p
CROSS JOIN LATERAL generate_series(0, CASE WHEN p.n % 24 = 0 THEN 1 ELSE 0 END) AS k
CROSS JOIN LATERAL (SELECT encode(sha256(convert_to(p.id || '-' || k, 'UTF8')), 'hex') AS sha256) h
WHERE p.n % 8 = 0
ON CONFLICT (place_id, sha256) DO NOTHING;

INSERT INTO youtube_channels (channel_id, title, overlay_type)
SELECT 'UC' || lpad(c::text, 22, '0'), 'Perf Channel ' || c, 'food'
FROM generate_series(1, 20) AS c
ON CONFLICT (channel_id) DO NOTHING;

INSERT INTO youtube_videos (video_id, channel_id, title, published_at, duration_seconds, last_verified_at)
SELECT 'perf' || lpad(v::text, 7, '0'), 'UC' || lpad((1 + v % 20)::text, 22, '0'), 'Perf food walk ' || v,
       timestamptz '2026-01-01 00:00:00Z' + v * interval '1 hour', 600 + v, now()
FROM generate_series(1, 500) AS v
ON CONFLICT (video_id) DO NOTHING;

-- The database triggers of migration 0009 copy these into places.youtube_video_ids.
INSERT INTO video_place_matches (video_id, place_id, confidence, method, start_seconds, status)
SELECT 'perf' || lpad(v::text, 7, '0'), p.id, 0.95, 'title_fuzzy',
       CASE WHEN k = 1 THEN 60 END, 'auto_approved'
FROM generate_series(1, 500) AS v
CROSS JOIN generate_series(0, 1) AS k
JOIN perf_places p ON p.n = 1 + (v * 31 + k * 8191) % 16487
ON CONFLICT (video_id, place_id) DO NOTHING;

-- The pins route answers 500 until an import has succeeded. A fixed time gives a fixed dataset_version.
INSERT INTO sync_runs (source, dataset_version, imported_count, status, finished_at)
SELECT 'food_poi_import', 'perf', 16487, 'succeeded', '2026-11-01T00:00:00Z'
WHERE NOT EXISTS (SELECT 1 FROM sync_runs WHERE source = 'food_poi_import' AND dataset_version = 'perf');
