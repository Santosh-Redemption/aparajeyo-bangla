-- migrate:up
-- v0.6 A1 (ADR-F05): a merge moves a place's reviews, views and media to its survivor in one
-- transaction, and records what it moved so that it can be undone.
-- R13: the audit tables live in ugc; their foreign keys point only to public.places(id) and
-- ugc.place_reviews(id).

-- A merge keeps the newer of one guest's two reviews; the older one is superseded and stops counting.
ALTER TABLE ugc.place_reviews DROP CONSTRAINT place_reviews_status_chk;
ALTER TABLE ugc.place_reviews ADD CONSTRAINT place_reviews_status_chk
  CHECK (status IN ('pending', 'approved', 'rejected', 'superseded'));

-- One row per merge: the loser's ID now resolves to the survivor.
CREATE TABLE ugc.place_merges (
  id                bigserial   PRIMARY KEY,
  loser_place_id    uuid        NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  survivor_place_id uuid        NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  -- The loser's app_view_count, added to the survivor's.
  app_views_moved   bigint      NOT NULL DEFAULT 0
                                CONSTRAINT place_merges_app_views_moved_chk CHECK (app_views_moved >= 0),
  -- 'importer' for an automatic merge, or who approved the queued pair.
  actor             text        NOT NULL,
  merged_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT place_merges_distinct_chk CHECK (loser_place_id <> survivor_place_id)
);
CREATE INDEX place_merges_loser_idx ON ugc.place_merges (loser_place_id);
CREATE INDEX place_merges_survivor_idx ON ugc.place_merges (survivor_place_id);

-- Every review a merge touched: moved to the survivor, or superseded on the loser.
CREATE TABLE ugc.place_review_moves (
  review_id     uuid   NOT NULL REFERENCES ugc.place_reviews(id) ON DELETE CASCADE,
  merge_id      bigint NOT NULL REFERENCES ugc.place_merges(id) ON DELETE CASCADE,
  from_place_id uuid   NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  to_place_id   uuid   NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  prior_status  text   NOT NULL
                       CONSTRAINT place_review_moves_prior_status_chk
                       CHECK (prior_status IN ('pending', 'approved', 'rejected')),
  PRIMARY KEY (merge_id, review_id)
);
CREATE INDEX place_review_moves_review_idx ON ugc.place_review_moves (review_id);

-- Overture marks venues that no longer trade; the importer logs them instead of staging them.
ALTER TABLE food_import_rejects DROP CONSTRAINT food_import_rejects_reason_check;
ALTER TABLE food_import_rejects ADD CONSTRAINT food_import_rejects_reason_check
  CHECK (reason IN ('outside_admin_polygons', 'foreign_country', 'no_name', 'unmapped_category',
                    'low_confidence', 'closed', 'temporarily_closed'));

-- An automated drop. Unlike a human 'rejected', it may be queued or merged again by a later run.
ALTER TABLE conflation_review_queue DROP CONSTRAINT conflation_review_queue_status_check;
ALTER TABLE conflation_review_queue ADD CONSTRAINT conflation_review_queue_status_check
  CHECK (status IN ('pending', 'approved', 'merged', 'rejected', 'dismissed'));

-- merge_places() runs as food_worker in the importer and the review-queue executor. 0021 gave the
-- worker no ugc table privileges; a merge needs these, and no more.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_worker') THEN
    GRANT SELECT, INSERT ON ugc.place_merges TO food_worker;
    GRANT USAGE ON SEQUENCE ugc.place_merges_id_seq TO food_worker;
    GRANT INSERT ON ugc.place_review_moves TO food_worker;
    -- reviewer_hash: a superseded review frees its guest's slot on the survivor (merge.py).
    GRANT SELECT, UPDATE (place_id, status, reviewer_hash) ON ugc.place_reviews TO food_worker;
    GRANT SELECT, INSERT (place_id, app_view_count), UPDATE (app_view_count, updated_at)
      ON ugc.place_stats TO food_worker;
  END IF;
END $$;

-- ADR-F02: which row of a duplicate group survives. Lower ranks first: any ODbL row before every
-- other row (ODbL data never flows out of an ODbL row), then by source. The importer and the
-- review-queue executor both order by it.
CREATE FUNCTION public.food_survivor_rank(source_license text, source text) RETURNS integer
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN CASE WHEN source_license = 'ODbL-1.0' THEN 0 ELSE 10 END
       + CASE source WHEN 'osm' THEN 0 WHEN 'chain_scraper' THEN 1 WHEN 'foursquare' THEN 2
                     WHEN 'alltheplaces' THEN 3 WHEN 'overture' THEN 4 ELSE 9 END;

-- migrate:down
-- Dropping the audit would strand merged IDs and superseded reviews, and v0.6 has no undo tool.
DO $$
DECLARE applied bigint;
BEGIN
  SELECT count(*) INTO applied FROM ugc.place_merges;
  IF applied > 0 THEN
    RAISE EXCEPTION '0023 down refused: % merge(s) are still applied (ugc.place_merges)', applied;
  END IF;
END $$;

-- A dismissed pair goes back to the queue rather than being lost.
UPDATE conflation_review_queue SET status = 'pending' WHERE status = 'dismissed';
ALTER TABLE conflation_review_queue DROP CONSTRAINT conflation_review_queue_status_check;
ALTER TABLE conflation_review_queue ADD CONSTRAINT conflation_review_queue_status_check
  CHECK (status IN ('pending', 'approved', 'merged', 'rejected'));

-- The old constraint cannot hold the new reasons, so their log rows go first.
DELETE FROM food_import_rejects WHERE reason IN ('closed', 'temporarily_closed');
ALTER TABLE food_import_rejects DROP CONSTRAINT food_import_rejects_reason_check;
ALTER TABLE food_import_rejects ADD CONSTRAINT food_import_rejects_reason_check
  CHECK (reason IN ('outside_admin_polygons', 'foreign_country', 'no_name', 'unmapped_category',
                    'low_confidence'));

DROP FUNCTION public.food_survivor_rank(text, text);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_worker') THEN
    REVOKE ALL ON ugc.place_reviews, ugc.place_stats FROM food_worker;
  END IF;
END $$;

DROP TABLE ugc.place_review_moves;
DROP TABLE ugc.place_merges;

ALTER TABLE ugc.place_reviews DROP CONSTRAINT place_reviews_status_chk;
ALTER TABLE ugc.place_reviews ADD CONSTRAINT place_reviews_status_chk
  CHECK (status IN ('pending', 'approved', 'rejected'));
