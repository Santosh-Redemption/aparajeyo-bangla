# ADR-0002: Live retrieval through Ports; no vectors or embeddings in v1

- **Status:** Accepted (2026-12-09)

## Context
The data already lives elsewhere and is owned by other tracks:
- **News + Official Alerts**: Product A's ParadeDB PG17 on Railway, which already has `bge-m3` `halfvec(1024)` + `pg_search` BM25.
- **Food**: the Food Supabase project. The data is mostly structured (`name_norm`, `name_roman`, `cuisines[]`, `category`, `pg_trgm`) with sparse OSM descriptions.

The chatbot's own Supabase Free project has a 500 MB limit. Embedding OSM-derived names would create an ODbL *derivative database* that drifts from the source.

## Decision
- **News**: `NewsSearchPort` → proposed **News contract v2.4** `GET /api/v1/news/search` (hybrid RRF in Product A), returning full `sources[]`. The proposal is drafted in `contracts/rag_chatbot/` for the News owner to adopt. Fallback, only if v2.4 can't ship: a chatbot-side mirror (re-open this ADR).
- **Food**: `FoodSearchPort` → proposed **Food v0.5** `GET /api/v1/food/search` (trigram on `name_norm`/`name_roman`/`cuisines`), plus the existing `GET /api/v1/pins` (district/category/sort/limit) and `GET /api/v1/pins/food/:id`. The Food owner implements it in a Food-track session.
- **Alerts**: `AlertsPort` → existing `GET /api/v1/alerts`, cached 60 s, filtered in code.
- **Help**: checked-in bilingual Help Cards with a closed `HelpTopicId`, looked up and not searched.
- **No pgvector in v1.** CI uses plain `postgres:17-alpine`.
- Counting questions ("how many restaurants in Sylhet") are answered as "top N shown", never as exact totals, because `total_count` counts the response, not all matches.

## Revisit trigger
Re-open when any of these happens: Travel prose content arrives, review text becomes a Source, or Help Cards exceed ~100. Default plan then: `gemini-embedding-001` at 768 dimensions stored as `halfvec(768)` in the **chatbot's** Supabase (`chat` schema). It must never be written into, or mixed with, OSM/Overture tables, and it must stay within the 500 MB limit.

## Consequences
- No ingestion pipelines and no index drift: answers match what the Map shows.
- Hard dependency on two contract additions owned by teammates. Development proceeds against in-memory fakes.
- Retrieval quality for News is Product A's responsibility. The chatbot evaluates it through the golden set.
