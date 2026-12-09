-- migrate:up
-- The chatbot's own database (ADR-0003): plain Postgres 17, no extensions. Nothing here references
-- Food, News or OSM data.
CREATE SCHEMA IF NOT EXISTS chat;

-- The global Daily LLM Ledger (ADR-0007): LLM calls made per BST calendar day, by every instance.
CREATE TABLE chat.llm_daily_ledger (
  day        date        PRIMARY KEY, -- Asia/Dhaka calendar date
  llm_calls  integer     NOT NULL DEFAULT 0 CHECK (llm_calls >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- migrate:down
DROP TABLE chat.llm_daily_ledger;
DROP SCHEMA chat;
