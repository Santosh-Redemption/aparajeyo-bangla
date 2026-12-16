-- migrate:up
CREATE TABLE ugc.travel_view_dedup (
  place_id     uuid          NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  visitor_hash character(64) NOT NULL CONSTRAINT travel_view_dedup_hash_chk CHECK (visitor_hash ~ '^[0-9a-f]{64}$'),
  hour_bucket  text          NOT NULL CONSTRAINT travel_view_dedup_hour_chk CHECK (hour_bucket ~ '^\d{4}-\d{2}-\d{2}T\d{2}$'),
  created_at   timestamptz   NOT NULL DEFAULT now(),
  PRIMARY KEY (place_id, visitor_hash, hour_bucket)
);

CREATE INDEX ugc_travel_view_dedup_created_ix ON ugc.travel_view_dedup (created_at);

CREATE FUNCTION ugc.record_travel_view(
  p_place_id     uuid,
  p_visitor_hash character(64),
  p_hour_bucket  text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ugc, public, pg_temp
AS $$
DECLARE
  v_inserted integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.places
    WHERE id = p_place_id
      AND overlay_type = 'travel'
      AND is_active
      AND NOT is_hidden
  ) THEN
    RETURN false;
  END IF;

  INSERT INTO ugc.travel_view_dedup (place_id, visitor_hash, hour_bucket)
  VALUES (p_place_id, p_visitor_hash, p_hour_bucket)
  ON CONFLICT (place_id, visitor_hash, hour_bucket) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN false;
  END IF;

  INSERT INTO ugc.place_stats AS s (place_id, app_view_count)
  VALUES (p_place_id, 1)
  ON CONFLICT (place_id) DO UPDATE
    SET app_view_count = s.app_view_count + 1,
        updated_at     = now();

  RETURN true;
END $$;
REVOKE ALL ON FUNCTION ugc.record_travel_view(uuid, character, text) FROM PUBLIC;

CREATE FUNCTION ugc.refresh_travel_youtube_view_counts() RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ugc, public, pg_temp
AS $$
  WITH visible AS (
    SELECT m.place_id,
           v.video_id,
           coalesce(v.view_count, 0) AS views,
           count(*) OVER (PARTITION BY v.video_id) AS places
    FROM public.video_place_matches m
    JOIN public.youtube_videos v ON v.video_id = m.video_id AND v.is_available
    JOIN public.places p ON p.id = m.place_id
      AND p.overlay_type = 'travel'
      AND p.is_active
      AND NOT p.is_hidden
    WHERE m.status IN ('auto_approved', 'approved')
  ), totals AS (
    SELECT place_id, sum(views / places)::bigint AS youtube_view_count
    FROM visible
    GROUP BY place_id
  ), wanted AS (
    SELECT t.place_id, t.youtube_view_count
    FROM totals t
    WHERE t.youtube_view_count > 0
    UNION ALL
    SELECT s.place_id, 0::bigint
    FROM ugc.place_stats s
    JOIN public.places p ON p.id = s.place_id
    WHERE p.overlay_type = 'travel'
      AND s.youtube_view_count > 0
      AND NOT EXISTS (
        SELECT 1
        FROM totals t
        WHERE t.place_id = s.place_id AND t.youtube_view_count > 0
      )
  )
  INSERT INTO ugc.place_stats AS s (place_id, youtube_view_count)
  SELECT place_id, youtube_view_count
  FROM wanted
  ON CONFLICT (place_id) DO UPDATE
    SET youtube_view_count = EXCLUDED.youtube_view_count,
        updated_at         = now()
    WHERE s.youtube_view_count IS DISTINCT FROM EXCLUDED.youtube_view_count;
$$;
REVOKE ALL ON FUNCTION ugc.refresh_travel_youtube_view_counts() FROM PUBLIC;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'travel_api') THEN
    CREATE ROLE travel_api NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'travel_worker') THEN
    CREATE ROLE travel_worker NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_travel') THEN
    CREATE ROLE directus_travel NOLOGIN;
  END IF;
  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    EXECUTE format('GRANT travel_worker TO %I', current_user);
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS travel_osm_stage AUTHORIZATION travel_worker;

GRANT USAGE ON SCHEMA public, ugc TO travel_api;
GRANT SELECT ON public.places, public.place_photos, public.youtube_channels, public.youtube_videos,
                public.video_place_matches, public.geo_districts, public.geo_upazilas, public.sync_runs
  TO travel_api;
GRANT SELECT ON ugc.place_stats TO travel_api;
GRANT EXECUTE ON FUNCTION ugc.record_travel_view(uuid, character, text) TO travel_api;

GRANT USAGE ON SCHEMA public, ugc TO travel_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.places, public.place_photos, public.youtube_channels,
                public.youtube_videos, public.video_place_matches, public.conflation_review_queue,
                public.sync_runs, public.travel_import_rejects
  TO travel_worker;
GRANT SELECT ON public.geo_districts, public.geo_upazilas TO travel_worker;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO travel_worker;
GRANT EXECUTE ON FUNCTION public.food_rebuild_place_media(uuid[]) TO travel_worker;
GRANT EXECUTE ON FUNCTION ugc.refresh_travel_youtube_view_counts() TO travel_worker;

GRANT USAGE ON SCHEMA public TO directus_travel;
GRANT SELECT ON public.places, public.place_photos, public.youtube_channels, public.youtube_videos,
                public.video_place_matches, public.conflation_review_queue,
                public.geo_districts, public.geo_upazilas
  TO directus_travel;
GRANT UPDATE (name_en_override, name_bn_override, geom_override, is_hidden, is_featured)
  ON public.places TO directus_travel;
GRANT UPDATE (status, reviewed_by, reviewed_at)
  ON public.video_place_matches TO directus_travel;
GRANT UPDATE (status)
  ON public.conflation_review_queue TO directus_travel;
GRANT INSERT (channel_id, title, overlay_type, is_active), UPDATE (title, is_active)
  ON public.youtube_channels TO directus_travel;

-- migrate:down
DROP SCHEMA IF EXISTS travel_osm_stage CASCADE;
REVOKE ALL ON FUNCTION ugc.record_travel_view(uuid, character, text) FROM travel_api;
REVOKE ALL ON FUNCTION ugc.refresh_travel_youtube_view_counts() FROM travel_worker;
REVOKE ALL ON FUNCTION public.food_rebuild_place_media(uuid[]) FROM travel_worker;
REVOKE ALL ON ALL TABLES IN SCHEMA ugc FROM travel_api, travel_worker;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM travel_api, travel_worker, directus_travel;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM travel_worker;
REVOKE USAGE ON SCHEMA ugc FROM travel_api, travel_worker;
REVOKE USAGE ON SCHEMA public FROM travel_api, travel_worker, directus_travel;
DROP ROLE IF EXISTS directus_travel;
DROP ROLE IF EXISTS travel_worker;
DROP ROLE IF EXISTS travel_api;
DROP FUNCTION IF EXISTS ugc.refresh_travel_youtube_view_counts();
DROP FUNCTION IF EXISTS ugc.record_travel_view(uuid, character, text);
DROP TABLE IF EXISTS ugc.travel_view_dedup;

