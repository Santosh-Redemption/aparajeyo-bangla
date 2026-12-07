-- migrate:up
-- Contract v0.4 (Proposed): "Most Viewed", "Most Popular" and "Top Rated" pins. Every pin carries view_count
-- and rating (Option B).
-- R13: view counts, review aggregates and popularity are kept in ugc, with a one-way foreign key
-- ugc.place_stats -> public.places(id). Nothing in public references ugc; public.places gains no column.
-- YouTube's own statistics.viewCount is YouTube data, read by the same videos.list call (0 extra units). It is
-- stored on public.youtube_videos (not an ODbL table) and shared out to places by
-- ugc.refresh_youtube_view_counts().

ALTER TABLE public.youtube_videos
  -- NULL: not read yet, or the owner hides the statistics.
  ADD COLUMN view_count bigint NULL
    CONSTRAINT youtube_videos_view_count_chk CHECK (view_count >= 0);

CREATE TABLE ugc.place_stats (
  place_id           uuid          PRIMARY KEY REFERENCES public.places(id) ON DELETE CASCADE,
  -- Deduplicated on-platform views (POST /api/v1/pins/food/:id/view). Written by food_api.
  app_view_count     bigint        NOT NULL DEFAULT 0
                                   CONSTRAINT place_stats_app_view_count_chk CHECK (app_view_count >= 0),
  -- This place's even share of the views of its visible videos. Written only by refresh_youtube_view_counts().
  youtube_view_count bigint        NOT NULL DEFAULT 0
                                   CONSTRAINT place_stats_youtube_view_count_chk CHECK (youtube_view_count >= 0),
  -- Approved guest reviews. Written only by the trigger on ugc.place_reviews.
  review_count       integer       NOT NULL DEFAULT 0
                                   CONSTRAINT place_stats_review_count_chk CHECK (review_count >= 0),
  review_sum         integer       NOT NULL DEFAULT 0
                                   CONSTRAINT place_stats_review_sum_chk CHECK (review_sum BETWEEN review_count AND 5 * review_count),
  -- Contract view_count.
  view_count         bigint        GENERATED ALWAYS AS (app_view_count + youtube_view_count) STORED,
  -- Contract rating: equal to round(avg(rating), 1) over approved reviews; NULL when there are none.
  rating             numeric(2,1)  GENERATED ALWAYS AS (
                       CASE WHEN review_count > 0 THEN round(review_sum::numeric / review_count, 1) END
                     ) STORED,
  -- Bayesian mean (prior 3.5, weight 5), used to order top_rated; NULL when unreviewed.
  rating_score       numeric(7,6)  GENERATED ALWAYS AS (
                       CASE WHEN review_count > 0 THEN round((review_sum + 17.5) / (review_count + 5), 6) END
                     ) STORED,
  -- Used to order most_popular (contract §9).
  popularity_score   numeric(12,6) GENERATED ALWAYS AS (
                       round(
                           ln(1 + app_view_count::numeric)
                         + 0.5 * ln(1 + youtube_view_count::numeric)
                         + 2 * ln(1 + review_count::numeric) * (((review_sum + 17.5) / (review_count + 5)) - 1) / 4
                       , 6)
                     ) STORED,
  updated_at         timestamptz   NOT NULL DEFAULT now()
);

-- Recomputes the review aggregates of the given places from their approved reviews. Places that no longer
-- exist, for example during ON DELETE CASCADE, are skipped by the joins.
-- Writers of one place take turns: each locks the place's row first, and so counts only after the previous
-- writer has committed. Each statement of this (volatile) function reads a fresh snapshot. Without the lock,
-- two reviews written at once would each count without the other, and the later count would stick.
CREATE FUNCTION ugc.refresh_review_stats(p_place_ids uuid[]) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ugc, public, pg_temp AS $$
  INSERT INTO ugc.place_stats (place_id)
  SELECT p.id FROM public.places p WHERE p.id = ANY (p_place_ids) ORDER BY p.id
  ON CONFLICT (place_id) DO NOTHING;

  SELECT 1 FROM ugc.place_stats WHERE place_id = ANY (p_place_ids) ORDER BY place_id FOR UPDATE;

  INSERT INTO ugc.place_stats AS s (place_id, review_count, review_sum)
  SELECT p.id, count(r.id)::int, coalesce(sum(r.rating), 0)::int
  FROM public.places p
  LEFT JOIN ugc.place_reviews r ON r.place_id = p.id AND r.status = 'approved'
  WHERE p.id = ANY (p_place_ids)
  GROUP BY p.id
  ON CONFLICT (place_id) DO UPDATE
    SET review_count = EXCLUDED.review_count, review_sum = EXCLUDED.review_sum, updated_at = now()
    WHERE (s.review_count, s.review_sum) IS DISTINCT FROM (EXCLUDED.review_count, EXCLUDED.review_sum);
$$;
REVOKE ALL ON FUNCTION ugc.refresh_review_stats(uuid[]) FROM PUBLIC;

-- Keeps the aggregates in step with every review write (API upsert, Directus moderation, delete), in the
-- same transaction.
CREATE FUNCTION ugc.trg_place_reviews_stats() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugc, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM ugc.refresh_review_stats(ARRAY[NEW.place_id]);
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM ugc.refresh_review_stats(ARRAY[OLD.place_id]);
  ELSE
    PERFORM ugc.refresh_review_stats(ARRAY[OLD.place_id, NEW.place_id]);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ugc.trg_place_reviews_stats() FROM PUBLIC;

CREATE TRIGGER place_reviews_stats
  AFTER INSERT OR DELETE OR UPDATE OF status, rating, place_id ON ugc.place_reviews
  FOR EACH ROW EXECUTE FUNCTION ugc.trg_place_reviews_stats();

-- Shares the views of each visible video (approved or auto-approved match, available video) evenly across
-- its visible places (active, not hidden, food), and returns the number of places whose share changed.
-- Inactive, merged or hidden places neither dilute a video's share nor get a row. A place that turns
-- hidden later has its share set back to 0 by the second branch of `wanted`. Called by the daily YouTube
-- workflow after revalidation and matching, and by `food-youtube-index --backfill-stats`.
CREATE FUNCTION ugc.refresh_youtube_view_counts() RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = ugc, public, pg_temp AS $$
  WITH visible AS (
    SELECT m.place_id, v.video_id, coalesce(v.view_count, 0) AS views,
           count(*) OVER (PARTITION BY v.video_id) AS places
    FROM public.video_place_matches m
    JOIN public.youtube_videos v ON v.video_id = m.video_id AND v.is_available
    JOIN public.places p ON p.id = m.place_id AND p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden
    WHERE m.status IN ('auto_approved', 'approved')
  ), totals AS (
    SELECT place_id, sum(views / places)::bigint AS youtube_view_count   -- bigint / bigint: floor
    FROM visible GROUP BY place_id
  ), wanted AS (
    SELECT t.place_id, t.youtube_view_count FROM totals t WHERE t.youtube_view_count > 0
    UNION ALL   -- places that had a share and lost it
    SELECT s.place_id, 0 FROM ugc.place_stats s
    WHERE s.youtube_view_count > 0
      AND NOT EXISTS (SELECT 1 FROM totals t WHERE t.place_id = s.place_id AND t.youtube_view_count > 0)
  ), changed AS (
    INSERT INTO ugc.place_stats AS s (place_id, youtube_view_count)
    SELECT place_id, youtube_view_count FROM wanted
    ON CONFLICT (place_id) DO UPDATE
      SET youtube_view_count = EXCLUDED.youtube_view_count, updated_at = now()
      WHERE s.youtube_view_count IS DISTINCT FROM EXCLUDED.youtube_view_count
    RETURNING 1
  )
  SELECT count(*)::int FROM changed;
$$;
REVOKE ALL ON FUNCTION ugc.refresh_youtube_view_counts() FROM PUBLIC;

-- Backfill: review aggregates for reviews written before this migration. YouTube view counts start NULL,
-- so they need no backfill.
SELECT ugc.refresh_review_stats(array_agg(DISTINCT place_id)) FROM ugc.place_reviews;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_api') THEN
    -- The API reads every column. It may only add views; aggregates and YouTube shares are not its to write.
    GRANT SELECT ON ugc.place_stats TO food_api;
    GRANT INSERT (place_id, app_view_count), UPDATE (app_view_count, updated_at) ON ugc.place_stats TO food_api;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_worker') THEN
    -- The worker writes youtube_videos.view_count through its existing grants (0010). It reaches ugc only
    -- through this one function; it gets no table privileges there.
    GRANT USAGE ON SCHEMA ugc TO food_worker;
    GRANT EXECUTE ON FUNCTION ugc.refresh_youtube_view_counts() TO food_worker;
  END IF;
END $$;

-- migrate:down
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_worker') THEN
    REVOKE EXECUTE ON FUNCTION ugc.refresh_youtube_view_counts() FROM food_worker;
    REVOKE USAGE ON SCHEMA ugc FROM food_worker;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_api') THEN
    REVOKE ALL ON ugc.place_stats FROM food_api;
  END IF;
END $$;
DROP TRIGGER place_reviews_stats ON ugc.place_reviews;
DROP FUNCTION ugc.trg_place_reviews_stats();
DROP FUNCTION ugc.refresh_youtube_view_counts();
DROP FUNCTION ugc.refresh_review_stats(uuid[]);
DROP TABLE ugc.place_stats;
ALTER TABLE public.youtube_videos DROP COLUMN view_count;
