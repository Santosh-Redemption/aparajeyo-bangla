# Chatbot (`rag_chatbot`) — Context & Ubiquitous Language

The Aparajeyo Assistant is a bilingual (Bangla + English, Banglish-tolerant) question-answering chat panel inside the Map (Product B). It answers questions about **Food**, **News**, **Official Alerts** and **platform help** for Bangladesh. Every factual claim is grounded in a numbered **Source** that deep-links back into the Map. Travel and Weather are not answered in v1.

Use these terms in code, tests, tickets and ADRs. If a term you need is missing, add it here first.

## Architecture at a glance

```
ChatPanel (Map UI, Vercel)                       src/features/chatbot/ui
   │  POST /api/v1/chat  (SSE over fetch)        NEXT_PUBLIC_CHAT_API_BASE_URL
   ▼
Chat Service (Hono/Bun, Render US)               src/features/chatbot/server
   ├─ Guards: RateLimit (shared Valkey, chat:*) + Daily LLM Ledger (chatbot Supabase)
   ├─ Planner      (LLM call 1: question → Plan JSON)
   ├─ Resolver     (code: Gazetteer, answer language, BST dates, default district)
   ├─ Retrieval    (code, in parallel: FoodSearchPort · NewsSearchPort · AlertsPort · HelpCards)
   ├─ Composer     (LLM call 2: Sources → answer text with [n], no tools)
   └─ CitationGuard (code: validates [n], emits `replace` on failure)
```

Decisions behind this shape are recorded in `adr/`.

## Glossary

### Conversation

- **Question**: one user message, at most 1,000 characters.
- **History**: the last ≤6 turns, sent by the client with every request. The server stores no conversation (*stateless*).
- **Map Context**: what the client sends about the Map's current state: `lang` (UI language), `selected_district_pcode`, `lens`.
- **Answer**: the Composer's text, containing **Citation Markers** `[n]`.
- **Turn Outcome**: one of `answered`, `clarified`, `refused`, `busy`, `rate_limited`, `error`.

### Pipeline

- **Plan**: the Planner's zod-validated JSON output: intents (≤2), raw Place Mentions, per-domain query parameters (bilingual `query_en` + `query_bn`), `help_topic`, `unsupported_domain`, `is_banglish`, optional `time_range`, optional `clarify`.
  - `time_range`: the time the Question asks about, or absent when it names none: `{ from, to }` as BST `YYYY-MM-DD`, or `{ relative: today | yesterday | this_week }`, which code resolves against today in BST (`this_week` = the last 7 days). The Planner is told today's BST date only to turn other named dates ("5 December", "last Friday") into absolute `{ from, to }`. It triggers `stale_data` when it starts after the data covers: Food only for explicit `{ from, to }` dates after `dataset_version` (a relative time is about News/Alerts freshness, so Food still answers it); News when it starts after today.
  - `news`: `{ query_en, query_bn, categories?, travel_alerts_only?, sort? }`, the `news_search` parameters. The query in the Answer Language is sent as `q`, the other as `q_alt` (bilingual expansion).
  - `alerts`: `{ categories?, min_severity? }`, the `alerts_check` filters. With a resolved district only alerts covering it are returned; with none (a national question) every active alert, National ones included.
  - `clarify`: `{ reason: "ambiguous_intent", options: [{ label_en, label_bn }] }`, the readings the Planner can't choose between. With 2+ readings it becomes an intent Clarification (first 5 offered); with fewer it is ignored.
- **Intent**: one of `food_find`, `food_detail`, `news_search`, `alerts_check`, `platform_help`, `geo_info`, `smalltalk`, `unsupported_domain`, `out_of_scope`.
- **Planner**: LLM call 1. It sees only the Question, History, Map Context and today's BST date, **never retrieved content**.
- **Resolver**: deterministic code that turns a Plan into a **Resolved Plan**: P-codes, Answer Language, clamped BST date range, Default Scope.
- **News Window**: the BST dates a News search covers: the Question's range, ending today at the latest, or the last 7 days when it names none. A range over 30 days keeps its end and is cut to 30 days, and the Answer says so.
- **Retrieval**: deterministic code that calls Ports in parallel and returns Sources. A Port whose upstream fails (an **Upstream Error**: non-2xx, timeout, network fault or off-contract body; never carrying the upstream's body) is dropped with a structured warning and the turn goes on (**Partial Failure**). Only when every domain the Intent needs fails (Pinned Alerts are secondary; a Help Card never fails) is the turn `error {upstream_down}`.
- **Unavailable Notice**: the templated sentence appended to the Answer as a final `delta` (or to a post-Retrieval Refusal) naming each domain that couldn't be searched, in the Answer Language. It is not a new event type.
- **Composer**: LLM call 2. It writes the Answer from Sources only, and has **no tools**.
- **CitationGuard**: deterministic post-Composer check. It strips unknown `[n]` and swaps an uncited factual Answer for a Refusal via the `replace` event.

### Grounding

- **Source**: one numbered, server-built record: `{ n, type: food|news|alert|help, id, title_en, title_bn, timestamp?, deep_link, attribution }`. The LLM never sees or writes URLs.
- **Citation Marker**: `[n]` in Answer text, referring to a Source.
- **Deep Link**: a Map URL built server-side in the format `src/lib/mapUrlState.ts` parses (re-implemented in the chatbot, never imported).
- **Pinned Alert**: an active Official Alert with `severity` `extreme` or `severe` whose `district_id` or `affected_district_ids` includes the resolved district. It is always added to the Composer input (`<pinned_alerts>`) whatever the Intent.
- **Attribution**: licensing text shown under Sources. For Food it is the API's `attribution_text` (OSM/ODbL, Overture). For News it is the outlet names.
- **Refusal**: a **templated** reply produced without an LLM call. Reasons: `no_results`, `unsupported_domain` (Travel/Weather: "coming soon", driven by `dataStatus` semantics), `stale_data`, `out_of_scope`, `no_valid_citations`.
- **Clarification**: a **templated** reply (no Composer call, no Retrieval) asking the user to pick between 2–5 candidates: an ambiguous place (`kind: place`, each option carrying its P-code) or the Planner's `clarify` (`kind: intent`). Turn Outcome `clarified`. Each option's `reply` is sent by the UI as the next Question and resolves to exactly that candidate. It is not a Refusal.

### Geography

- **P-code**: HDX COD-AB v03 identifier. `ADM2_PCODE` (6 chars, e.g. `BD3026`) for a district, `ADM3_PCODE` (10 chars) for an upazila or city corporation.
- **Gazetteer**: the checked-in `server/gazetteer/gazetteer.json`, built from `contracts/news_map/geo_codes.json` (64 districts, 495 upazilas, 12 city corporations) plus curated aliases (legacy spellings, romanized forms, localities).
- **Place Mention**: raw place text extracted by the Planner (e.g. "shylet", "পুরান ঢাকা").
- **Resolution**: the Gazetteer turns a Place Mention into a P-code: `resolved`, `ambiguous` (→ Clarification) or `unknown` (→ Default Scope, else national).
- **Qualified Place**: the two reply forms of a place Clarification option, which the Gazetteer resolves exactly: `"Name, District"` (the upazila of that name in that district) and `"Name district"` / `"Name জেলা"` (the district). A district named in another Place Mention of the same Question narrows an ambiguous mention the same way.
- **Locality Alias**: a curated sub-upazila name (Old Dhaka, Gulshan) mapped to an ADM3 or ADM2 P-code.
- **Default Scope**: `selected_district_pcode` from Map Context, used when the Question names no place. An explicit place overrides it.

### Language

- **Answer Language**: `bn` if the Question contains Bengali script. Otherwise, `is_banglish` → the UI `lang` (default `bn`). Otherwise `en`. Decided in code, not by the LLM.
- **Banglish**: Bangla written in Latin script ("sylhet e valo kacchi kothay").
- **Lookup Normalization**: the chatbot's *minimal* text normalization (Unicode NFC, whitespace/case folding, Bangla→ASCII digits), used **only for Gazetteer lookup**. Not a port of `csebuetnlp/normalizer` (see ADR-0006).

### Ports (seams)

Each Port has an in-memory fake (tests, local runs) and a thin `fetch` adapter (`*/http.ts`) with a per-call timeout (`CHAT_UPSTREAM_TIMEOUT_MS`, default 3 s).

- **LlmPort**: `plan()` / `compose()` against a provider. Adapters: Gemini, Groq, Fake (fixture-replay).
- **FoodSearchPort**: Food lookup by text, district, category, cuisine and sort. Backed by the proposed Food v0.5 `GET /api/v1/food/search` plus the existing `GET /api/v1/pins`.
- **NewsSearchPort**: hybrid cluster search. Backed by the proposed News v2.4 `GET /api/v1/news/search` (revised: lexical RRF, `q` + `q_alt`, non-wire `sources[]` only, freshness in the `X-Query-Time` header).
- **Search Cache**: the in-process LRU in front of FoodSearchPort and NewsSearchPort: ≤200 entries, 5 minutes each, failures not cached. Never in the shared Valkey.
- **AlertsPort**: the active Official Alerts list (`GET /api/v1/alerts`), cached for 60 s.
- **LedgerPort**: the durable daily LLM-call counter in the chatbot's Supabase.
- **RateLimitPort**: per-visitor and per-IP counters in the shared Valkey under `chat:rl:*` (hashed IDs, every key with a TTL). When Valkey is unreachable each instance counts in memory.
- **MetricsPort**: one anonymized row per request in `chat.request_metrics` (Turn Outcome, intents, provider, usage, latency, hashed Visitor ID), kept 90 days. `rate_limited` requests are not written.
- **Help Card**: a checked-in bilingual markdown card in `server/help/` identified by a closed **HelpTopicId**.

### Providers & limits

- **Primary / Fallback Provider**: Gemini (`gemini-3.5-flash-lite`) → Groq (`openai/gpt-oss-20b` for the Planner, `openai/gpt-oss-120b` for the Composer). Model IDs are configuration. Each stage starts on the Primary; `done` names the provider and model that composed (or planned, for a templated reply) and `fallback_used` says whether either stage fell back.
- **Provider Attempt**: one HTTP request to a provider, failed ones and malformed-Plan re-asks included. Every attempt counts in the Daily LLM Ledger; `usage.llm_calls` counts pipeline stages (≤2).
- **Daily LLM Ledger**: global daily cap on LLM calls (BST day). When it is exhausted, requests get `busy` before any LLM call.
- **Degraded Ledger**: when Supabase is unreachable, each instance falls back to an in-memory daily cap set to a conservative fraction of the real one.
- **Visitor ID**: `chat_visitor_id`, a random token in `localStorage`. It is not PII and not linked to the Food reviewer token.

### Streaming (SSE event types)

`status` → `sources` → `delta`* → (`replace`)? → `done`; `error` may occur at any point.
- **status**: progress (`planning`, `searching:food`, `searching:news`, …).
- **sources**: the full Source list, sent before any text.
- **delta**: a piece of Answer text.
- **replace**: `{ text, reason }`. The UI replaces the bubble's text. Used for `no_valid_citations` and mid-stream Refusals.
- **done**: `{ outcome, provider, model, usage }`.
- **error**: `{ code: busy | rate_limited | upstream_down | bad_request | internal }`.

## Out of scope for v1

Travel and Weather answers, review text as Sources, vectors/embeddings, server-side sessions, accounts, Turnstile, the News Portal (Product A) surface, and storing raw user Questions.
