---
id: 0010
title: "Slice 8: News questions via NewsSearchPort with outlet names and Trust Score"
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: [0009]
---

## What
`news_search` intent → bilingual `query_en`/`query_bn` + P-code + BST date range (resolved in code from "today"/"yesterday"/"this week", capped at 30 days) → `NewsSearchPort` (in-memory fake built from the v2.4 proposal mocks) → news Sources (`story=<id>` deep links) whose attribution lists outlet names, with the Trust Score in the Source payload. Two-intent questions (food + news) retrieve in parallel.

## Why
News is the largest domain. The seam lets the chatbot ship before Product A implements v2.4 (ADR-0002).

## Acceptance criteria
- [x] "What happened in Gazipur yesterday?" sends `from = to = yesterday (BST)` to the port.
- [x] A requested range over 30 days is clamped, and the Answer says so.
- [x] Each cited news Source names at least one outlet.
- [x] A two-intent Question calls both ports concurrently (asserted via the fakes).

## Comments

- 2026-12-10 (implementation, against the **revised** v2.4 proposal): `server/news/` (port with the v2.4 types re-declared next to it, as in `food/` and `alerts/`; `contract/` stays client-safe; in-memory fake that pre-filters like §2.1; Retrieval/Sources). Rules as built: `q` is the Planner's query in the Answer Language and `q_alt` the other one (omitted when missing or identical); `include_claims: false` and `include_mentioned_districts: true` (with a district) are always sent; `category`, `travel_alerts_only`, `sort` and `upazila_id` are sent only when set; `limit: 5`. `Plan.time_range` also takes `{ relative: today | yesterday | this_week }`, resolved in code (`server/timeRange.ts`). The News Window is the last 7 BST days by default and ends today at the latest. Over 30 days it keeps its end, and a templated notice is appended after the Composer's text. A range wholly after today is a `stale_data` Refusal with no News call (Pinned Alerts still cited). A cluster with no original (non-wire) outlet is never cited. News Sources: `story` deep link per §5.2 (`time` left unencoded), outlet names in the Answer Language as attribution, both name lists, the Trust Score. The Composer gets the headline, summary, area, outlets and Trust Score in the Answer Language only; no `portal_url` or article URLs. The port returns `{ response, query_time }`, where `query_time` is `X-Query-Time` or null; nothing reads it yet. Open: a NewsSearchPort failure still fails the whole turn (see 0014).
