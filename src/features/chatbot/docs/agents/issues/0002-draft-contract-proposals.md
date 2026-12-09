---
id: 0002
title: Draft Food v0.5 search, News v2.4 search and Chatbot API contract proposals
labels: [ready-for-agent]
status: open
parent: prd-0001
blocked_by: []
---

## What
In the Docs repo, under `contracts/rag_chatbot/` only (never edit `contracts/news_map/` or `contracts/food_map/`), write:
1. `food_v0.5_search_proposal.md` + types: `GET /api/v1/food/search?q=&district_id=&upazila_id=&category=&cuisine=&sort=&limit=≤20`. Trigram on `name_norm`/`name_roman`/`cuisines`, returning `FoodPinProperties`-shaped items + `score` + `dataset_version` + `attribution_text`. Validation and error shapes follow the v0.4 conventions.
2. `news_v2.4_search_proposal.md` + types: `GET /api/v1/news/search?q=&lang=&district_id=&upazila_id=&category=&from=&to=&precision=&limit=≤10`. Hybrid `bge-m3` + `pg_search` RRF over clusters (`content_type = news`), max range 30 days. Returns `NewsPinDetail` without `fact_attributions` but **with full `sources[]`**, plus `score`, `matched_lang`, `query_time`.
3. `chatbot_api_contract.md` + `types.ts`: `POST /api/v1/chat` request (`question`, `history[≤6]`, `context{lang, selected_district_pcode, lens}`, `visitor_id`), SSE events (`status`, `sources`, `delta`, `replace`, `done`, `error`) with payload types, `GET /health`, the error codes, the Source shape and the Deep Link formats.
4. Mock JSON for each.

## Why
Lets the Food owner and the News teammate build in parallel against a fixed seam (ADR-0002). Slice 3 depends on the Food shape.

## Acceptance criteria
- [ ] Three proposal docs + `types.ts` + mocks exist in `contracts/rag_chatbot/`.
- [ ] Types use snake_case JSON and HDX COD-AB v03 P-codes, matching existing contract conventions.
- [ ] The chatbot's `contract/` zod schemas (later slices) are derived from these documents.
- [ ] The user is told which proposals need teammate sign-off (tickets 0016, 0017).

## Comments

### 2026-12-09: Drafted (awaiting teammate sign-off)

Written to the Docs repo, `Aparajeyo_Doc/Documentaion/contracts/rag_chatbot/`. Nothing in `contracts/food_map/` or `contracts/news_map/` was changed.

- `food_v0.5_search_proposal.md` + `food_v0.5_search_types.ts`, with mocks `food_search.json` and `food_search_empty.json`. Adds two error codes: `INVALID_UPAZILA` and `INVALID_CUISINE`. At least one filter is required. `limit` is 1–20 (default 10). `sort` adds `relevance`.
- `news_v2.4_search_proposal.md` + `news_v2.4_search_types.ts`, with mock `news_search.json`. `q` is required. The window defaults to the last 7 days and can be at most 30. `limit` is 1–10 (default 5). `query_time` is a response-level field. `fact_attributions` is left out and the full `sources[]` is kept.
- `chatbot_api_contract.md` + `types.ts`, with mocks for the request, the answered/clarified/refused/replaced/error streams, the pre-stream `429` and `/health`. Decisions:
  - `bad_request`, `rate_limited` and `busy` are pre-stream JSON errors (400/429/503). Only `upstream_down` and `internal` can arrive as an SSE `error`.
  - `sources` is sent exactly once, before any `delta`.
  - A Clarification is carried in `done.clarification`, and each option has a `reply` the UI sends as the next question.
  - Deep Links are relative v2 URLs (`/?lens=food&place=`, `/?lens=news&story=&date=&time=&d=`, `/?alert=`, `/?d=&s=`).
  - Sources are a discriminated union by `type`.
- All 11 mocks type-check against the types (`tsc --strict`, checked with one deliberate failure).

Notes:
- The Docs-repo `news_map` contract still reads v2.1. The app's copy (`src/features/news/contract/types.ts`) is v2.3. v2.4 builds on v2.3.
- `AlertSeverity` is `extreme|severe|moderate|minor`. The contract defines Pinned Alerts as `extreme|severe`, but CONTEXT.md says "high/critical". The glossary needs aligning.

Sign-off: Food owner → 0016, News owner → 0017, Map owner (Deep Link params + mounting) → 0019. Leaving the ticket open until the zod schemas are derived in slice 0003.

### 2026-12-09: Housekeeping follow-ups done

- The CONTEXT.md glossary and ADR-0004 now define Pinned Alerts as `extreme`/`severe`, matching the contract and `AlertSeverity`.
- Deep Links were checked read-only against `src/lib/mapUrlState.ts`. `parseV2UrlState` treats `/?lens=food&place={id}` as canonical (`buildV2PlaceShareUrl` and `serializeV2UrlSearch` write it). `/?overlay=food&pin=&district=` is parsed only as a legacy fallback. `story`+`d`, `alert` and `d`=P-code-or-slug also match §5.2. The contract needs no change. The chatbot has no Deep Link builder yet. It lands with the first Source that has a Map target (slice 3, ticket 0005), together with the contract test that pins the format.
