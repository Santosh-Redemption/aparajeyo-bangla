-- migrate:up
-- Guest ratings and reviews (contract v0.3, Proposed). This brings part of Phase 4 (community-ugc)
-- forward as a no-login MVP.
-- R13: user-generated content never shares a table with ODbL rows. It lives in its own schema, and
-- foreign keys point one way only: ugc.* -> public.places(id). Nothing in public references ugc.
CREATE SCHEMA IF NOT EXISTS ugc;

CREATE TABLE ugc.place_reviews (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id      uuid        NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  -- Phase 4 (Better Auth): the signed-in author. NULL for guest reviews.
  user_id       text        NULL,
  -- HMAC-SHA256 of the guest's reviewer_token, or of the client IP when there is none. Never a raw IP.
  reviewer_hash text        NOT NULL,
  author_name   text        NOT NULL DEFAULT 'Anonymous'
                            CONSTRAINT place_reviews_author_name_chk CHECK (char_length(author_name) BETWEEN 1 AND 50),
  rating        smallint    NOT NULL CONSTRAINT place_reviews_rating_chk CHECK (rating BETWEEN 1 AND 5),
  -- NULL is a rating-only review; an empty string is never stored.
  comment       text        NULL
                            CONSTRAINT place_reviews_comment_chk CHECK (comment IS NULL OR char_length(comment) BETWEEN 1 AND 500),
  -- The MVP approves reviews that pass server-side moderation; Directus moderation may write 'pending'.
  status        text        NOT NULL DEFAULT 'approved'
                            CONSTRAINT place_reviews_status_chk CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  -- One review per guest device and place: a returning guest updates it (anti rating-bombing).
  CONSTRAINT place_reviews_one_per_reviewer UNIQUE (place_id, reviewer_hash)
);

-- The reviews list and the rating aggregates read approved rows of one place, newest first.
CREATE INDEX place_reviews_place_approved_idx
  ON ugc.place_reviews (place_id, created_at DESC) WHERE status = 'approved';

-- The API writes reviews; it still only reads public (0010). Guarded so that the file also runs where
-- the roles are managed elsewhere (Supabase).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_api') THEN
    GRANT USAGE ON SCHEMA ugc TO food_api;
    GRANT SELECT, INSERT, UPDATE ON ugc.place_reviews TO food_api;
  END IF;
END $$;

-- migrate:down
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_api') THEN
    REVOKE ALL ON ugc.place_reviews FROM food_api;
    REVOKE USAGE ON SCHEMA ugc FROM food_api;
  END IF;
END $$;
DROP TABLE ugc.place_reviews;
DROP SCHEMA ugc;
