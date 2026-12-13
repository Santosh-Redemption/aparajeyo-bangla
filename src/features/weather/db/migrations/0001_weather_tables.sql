-- migrate:up
-- Weather overlay (Phase 1). Written only by src/features/weather/workers/weather_sync.py.
-- Districts are keyed by HDX COD-AB v03 ADM2_PCODE. Times are timestamptz; the worker writes
-- Asia/Dhaka (+06:00) values and readers serialise them back in Asia/Dhaka.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE weather_district_hourly (
  district_id               text        NOT NULL CHECK (district_id ~ '^BD[0-9]{4}$'),
  valid_at                  timestamptz NOT NULL,
  temperature_2m            real        NOT NULL CHECK (temperature_2m BETWEEN -10 AND 60),
  apparent_temperature      real        NOT NULL CHECK (apparent_temperature BETWEEN -10 AND 60),
  relative_humidity_2m      smallint    NOT NULL CHECK (relative_humidity_2m BETWEEN 0 AND 100),
  precipitation             real        NOT NULL CHECK (precipitation >= 0),
  precipitation_probability smallint    NOT NULL CHECK (precipitation_probability BETWEEN 0 AND 100),
  uv_index                  real        NOT NULL CHECK (uv_index BETWEEN 0 AND 20),
  weather_code              smallint    NOT NULL CHECK (weather_code BETWEEN 0 AND 99),
  is_day                    boolean     NOT NULL,
  fetched_at                timestamptz NOT NULL,
  PRIMARY KEY (district_id, valid_at)
);

CREATE INDEX weather_district_hourly_valid_at_idx ON weather_district_hourly (valid_at);

CREATE TABLE weather_district_summary (
  district_id            text        PRIMARY KEY CHECK (district_id ~ '^BD[0-9]{4}$'),
  name_en                text        NOT NULL,
  name_bn                text        NOT NULL,
  centroid               geometry(Point, 4326) NOT NULL,
  issued_at              timestamptz NOT NULL,
  hourly_start           timestamptz NOT NULL,
  -- Rain Forecast
  next_rain_in_hours     smallint    CHECK (next_rain_in_hours BETWEEN 0 AND 47),
  rain_24h_total_mm      real        NOT NULL CHECK (rain_24h_total_mm >= 0),
  max_rain_prob_24h      smallint    NOT NULL CHECK (max_rain_prob_24h BETWEEN 0 AND 100),
  rain_level_24h         text        NOT NULL CHECK (rain_level_24h IN (
                           'none','light','moderate','moderately_heavy','heavy','very_heavy')),
  -- Temperature & Feels-Like Comfort (current hour)
  temperature_c          real        NOT NULL CHECK (temperature_c BETWEEN -10 AND 60),
  apparent_temperature_c real        NOT NULL CHECK (apparent_temperature_c BETWEEN -10 AND 60),
  relative_humidity_pct  smallint    NOT NULL CHECK (relative_humidity_pct BETWEEN 0 AND 100),
  uv_index               real        NOT NULL CHECK (uv_index BETWEEN 0 AND 20),
  weather_code           smallint    NOT NULL CHECK (weather_code BETWEEN 0 AND 99),
  is_day                 boolean     NOT NULL,
  comfort_tier           text        NOT NULL CHECK (comfort_tier IN (
                           'cold_wave','cool','comfortable','muggy','heat_caution','extreme_heat')),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX weather_district_summary_centroid_gix ON weather_district_summary USING gist (centroid);

-- migrate:down
DROP TABLE weather_district_summary;
DROP TABLE weather_district_hourly;
