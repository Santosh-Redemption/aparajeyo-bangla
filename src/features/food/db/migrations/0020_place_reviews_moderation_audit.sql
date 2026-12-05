-- migrate:up
-- Moderation audit of guest reviews (api/moderation.ts). Layer 1 rules decide alone, or a Judge (an
-- LLM: Gemini, then Groq) decides on text that the rules only flag as mild. The API writes these
-- columns on every insert and on every edit, together with status: an edit is moderated again.
-- Rows written before this migration have NULL in every column. A blocked review is never stored.
ALTER TABLE ugc.place_reviews
  -- Who decided: 'rules' (Layer 1, alone or because no Judge answered) or 'ai' (a Judge).
  ADD COLUMN moderation_source     text             NULL
    CONSTRAINT place_reviews_moderation_source_chk CHECK (moderation_source IN ('rules', 'ai')),
  -- A thamen-bhai Category or a Judge-only one (harassment, hate, threat). NULL when nothing was found.
  ADD COLUMN moderation_category   text             NULL,
  -- 0 to 1. Rule decisions are 1; a decision made without the Judge that should have decided is 0.
  ADD COLUMN moderation_confidence double precision NULL
    CONSTRAINT place_reviews_moderation_confidence_chk CHECK (moderation_confidence BETWEEN 0 AND 1),
  -- A short explanation for moderators (at most 200 characters from thamen-bhai). Never sent to clients.
  ADD COLUMN moderation_reason     text             NULL,
  -- The Judge that answered, such as 'groq:openai/gpt-oss-20b'.
  ADD COLUMN moderation_judge      text             NULL,
  -- Why a Judge should have decided but did not: timeout, rate-limited, error, invalid-response, circuit-open.
  ADD COLUMN moderation_degraded   text             NULL;

-- The moderation queue: pending reviews, oldest first.
CREATE INDEX place_reviews_pending_idx ON ugc.place_reviews (created_at) WHERE status = 'pending';

-- migrate:down
DROP INDEX ugc.place_reviews_pending_idx;
ALTER TABLE ugc.place_reviews
  DROP COLUMN moderation_degraded,
  DROP COLUMN moderation_judge,
  DROP COLUMN moderation_reason,
  DROP COLUMN moderation_confidence,
  DROP COLUMN moderation_category,
  DROP COLUMN moderation_source;
