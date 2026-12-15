-- migrate:up
CREATE FUNCTION public.is_valid_travel_seasons(p_tags jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_tags IS NULL OR NOT (p_tags ? 'best_seasons') THEN true
    WHEN jsonb_typeof(p_tags -> 'best_seasons') <> 'array' THEN false
    ELSE NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_tags -> 'best_seasons') AS elem
      WHERE jsonb_typeof(elem) <> 'string'
         OR (elem #>> '{}') NOT IN ('winter', 'monsoon', 'summer', 'year_round')
    )
  END;
$$;

ALTER TABLE public.places
  ADD CONSTRAINT places_travel_category_chk CHECK (
    overlay_type <> 'travel' OR category IN (
      'beach_coast',
      'hill_nature',
      'heritage_historical',
      'forest_wildlife',
      'river_haor',
      'island',
      'religious_cultural',
      'park_resort',
      'museum_landmark',
      'other'
    )
  );

ALTER TABLE public.places
  ADD CONSTRAINT places_travel_cuisines_empty_chk CHECK (
    overlay_type <> 'travel' OR cardinality(cuisines) = 0
  );

ALTER TABLE public.places
  ADD CONSTRAINT places_travel_best_seasons_chk CHECK (
    overlay_type <> 'travel' OR public.is_valid_travel_seasons(tags)
  );

CREATE INDEX places_travel_eff_geom_gix
  ON public.places USING gist (eff_geom)
  WHERE overlay_type = 'travel' AND is_active AND NOT is_hidden;

CREATE INDEX places_travel_district_ix
  ON public.places (district_id, eff_name_en, eff_name_bn, id)
  WHERE overlay_type = 'travel' AND is_active AND NOT is_hidden;

CREATE INDEX places_travel_featured_ix
  ON public.places (is_featured DESC, id)
  WHERE overlay_type = 'travel'
    AND is_active
    AND NOT is_hidden
    AND (is_featured OR cardinality(youtube_video_ids) > 0);

CREATE INDEX places_travel_photo_sync_ix
  ON public.places (photos_synced_at NULLS FIRST)
  WHERE overlay_type = 'travel' AND is_active AND NOT is_hidden;

CREATE INDEX places_travel_seasons_gin
  ON public.places USING gin ((tags -> 'best_seasons'))
  WHERE overlay_type = 'travel' AND is_active AND NOT is_hidden;

CREATE TABLE public.travel_import_rejects (
  id         bigserial   PRIMARY KEY,
  run_id     integer     REFERENCES public.sync_runs(id) ON DELETE SET NULL,
  source     text        NOT NULL,
  source_id  text        NOT NULL,
  reason     text        NOT NULL,
  payload    jsonb       NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- migrate:down
DROP TABLE IF EXISTS public.travel_import_rejects;
DROP INDEX IF EXISTS public.places_travel_seasons_gin;
DROP INDEX IF EXISTS public.places_travel_photo_sync_ix;
DROP INDEX IF EXISTS public.places_travel_featured_ix;
DROP INDEX IF EXISTS public.places_travel_district_ix;
DROP INDEX IF EXISTS public.places_travel_eff_geom_gix;
ALTER TABLE public.places DROP CONSTRAINT IF EXISTS places_travel_best_seasons_chk;
ALTER TABLE public.places DROP CONSTRAINT IF EXISTS places_travel_cuisines_empty_chk;
ALTER TABLE public.places DROP CONSTRAINT IF EXISTS places_travel_category_chk;
DROP FUNCTION IF EXISTS public.is_valid_travel_seasons(jsonb);

