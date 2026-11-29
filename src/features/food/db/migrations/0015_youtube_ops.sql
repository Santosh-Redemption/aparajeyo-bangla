-- migrate:up
-- Appendix A.14 (numbered 0012 there; 0012-0014 are taken).
CREATE TABLE youtube_quota_ledger (
  bst_date     date PRIMARY KEY,
  units_budget integer NOT NULL CHECK (units_budget > 0),
  units_used   integer NOT NULL DEFAULT 0,
  CHECK (units_used <= units_budget)
);

CREATE TABLE youtube_index_runs (
  channel_id    text NOT NULL REFERENCES youtube_channels (channel_id),
  bst_date      date NOT NULL,
  status        text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'deferred')),
  attempts      smallint NOT NULL DEFAULT 1,
  pages_fetched integer NOT NULL DEFAULT 0,
  videos_new    integer NOT NULL DEFAULT 0,
  units_used    integer NOT NULL DEFAULT 0,
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  error         text,
  PRIMARY KEY (channel_id, bst_date)
);

CREATE TABLE youtube_revalidate_runs (
  bst_date       date PRIMARY KEY,
  status         text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'deferred')),
  batch_size     integer NOT NULL,
  videos_checked integer NOT NULL DEFAULT 0,
  videos_removed integer NOT NULL DEFAULT 0,
  units_used     integer NOT NULL DEFAULT 0,
  started_at     timestamptz NOT NULL DEFAULT now(),
  finished_at    timestamptz
);

CREATE TABLE youtube_dead_letters (
  id              bigserial PRIMARY KEY,
  workflow        text NOT NULL,
  step            text NOT NULL,
  idempotency_key text NOT NULL,
  payload         jsonb NOT NULL,
  error_class     text NOT NULL,
  error_message   text NOT NULL,
  attempts        smallint NOT NULL DEFAULT 1,
  first_failed_at timestamptz NOT NULL DEFAULT now(),
  last_failed_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at     timestamptz,
  UNIQUE (workflow, step, idempotency_key)
);
CREATE INDEX youtube_dead_letters_open_ix ON youtube_dead_letters (first_failed_at) WHERE resolved_at IS NULL;

CREATE TABLE video_match_log (
  id         bigserial PRIMARY KEY,
  video_id   text NOT NULL REFERENCES youtube_videos (video_id),
  place_id   uuid REFERENCES places (id),
  confidence numeric(3,2) NOT NULL,
  method     text NOT NULL,
  reason     text NOT NULL,
  logged_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE youtube_channels
  ADD COLUMN backfill_page_token text,
  ADD COLUMN backfill_complete   boolean NOT NULL DEFAULT false;

GRANT SELECT, INSERT, UPDATE, DELETE ON youtube_quota_ledger, youtube_index_runs, youtube_revalidate_runs,
                                        youtube_dead_letters, video_match_log TO food_worker;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO food_worker;

-- migrate:down
ALTER TABLE youtube_channels DROP COLUMN backfill_complete, DROP COLUMN backfill_page_token;
DROP TABLE video_match_log;
DROP TABLE youtube_dead_letters;
DROP TABLE youtube_revalidate_runs;
DROP TABLE youtube_index_runs;
DROP TABLE youtube_quota_ledger;
