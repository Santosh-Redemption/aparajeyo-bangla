-- migrate:up
CREATE INDEX places_travel_national_ix
  ON public.places (is_featured DESC, cardinality(youtube_video_ids) DESC, eff_name_en, eff_name_bn, id)
  WHERE overlay_type = 'travel'
    AND is_active
    AND NOT is_hidden;

-- migrate:down
DROP INDEX IF EXISTS public.places_travel_national_ix;
