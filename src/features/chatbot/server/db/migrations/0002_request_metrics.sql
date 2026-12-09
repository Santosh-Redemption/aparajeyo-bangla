-- migrate:up
-- Anonymized per-request metrics (ADR-0008), kept 90 days (metrics/requestMetrics.ts purges older
-- rows). No Question text, no History, no Answer text, no IP, no raw Visitor ID: none has a column.
CREATE TABLE chat.request_metrics (
  id             bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT now(),
  visitor_hash   text        NOT NULL CHECK (visitor_hash ~ '^[0-9a-f]{32}$'), -- salted SHA-256, truncated
  outcome        text        NOT NULL
                 CHECK (outcome IN ('answered', 'clarified', 'refused', 'busy', 'rate_limited', 'error')),
  refusal_reason text,
  intents        text[]      NOT NULL DEFAULT '{}',
  domains        text[]      NOT NULL DEFAULT '{}',
  answer_lang    text        CHECK (answer_lang IN ('bn', 'en')),
  provider       text,
  model          text,
  fallback_used  boolean     NOT NULL DEFAULT false,
  llm_calls      smallint    NOT NULL DEFAULT 0 CHECK (llm_calls >= 0),
  input_tokens   integer     NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens  integer     NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  latency_ms     integer     NOT NULL CHECK (latency_ms >= 0)
);

CREATE INDEX request_metrics_created_at_idx ON chat.request_metrics (created_at);

-- migrate:down
DROP TABLE chat.request_metrics;
