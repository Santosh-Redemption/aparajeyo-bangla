---
id: 0014
title: "Slice 12: real HTTP adapters, eval:live harness, Dockerfile and Render deploy"
labels: [ready-for-agent]
status: open
parent: prd-0001
blocked_by: [0013, 0016, 0017, 0018]
---

## What
- HTTP adapters for `FoodSearchPort` (v0.5 search + v0.4 pins/detail), `NewsSearchPort` (v2.4) and `AlertsPort` (v2.3 `/api/v1/alerts`), with in-process LRU caching (≤200 entries, 5-minute TTL). Contract tests replay the Docs-repo mocks (`contracts/rag_chatbot/`, `food_map/mocks`, `news_map/mocks`).
- `eval/run.ts` + `bun run eval:live`: the golden set grown to ~90 items (30 bn / 30 en / 30 Banglish, incl. refusal, ambiguity and injection cases). Gates: 100% citation validity, ≥90% routing, 100% no-data refusals. Groq judge for groundedness.
- `server/Dockerfile` mirroring `food/api`. Daily Supabase keep-alive. Env documentation. The compliance grep job in `chatbot.yml`.

## Why
Replaces the fakes with the real services and proves quality before launch (ADR-0010).

## Acceptance criteria
- [ ] Adapters map upstream errors to `upstream_down` without leaking upstream bodies.
- [ ] `eval:live` prints per-gate results and exits non-zero on failure; it never runs on PRs.
- [ ] The CI compliance grep fails on `maps.googleapis`, `places.googleapis`, `search.list`, and on committed secrets.
- [ ] The service runs on Render US with the CORS allowlist enforced.

## Comments

- 2026-12-10 (decision, from 0009/0010): partial failures degrade, they don't fail the turn. If a secondary fetch fails (the Pinned Alerts list during a Food/News turn), or one domain fails in a multi-domain turn (e.g. News down in a food + news Question), the turn goes on with the Sources that did arrive and carries a warning instead of the whole response becoming `error {upstream_down}`. Only when every Port the Intent needs fails (or the LLM providers do) is the turn `upstream_down`. The adapters added here must make this possible: they raise a typed upstream error that Retrieval can catch per Port. The warning's wire form (e.g. a templated notice in the Answer and/or a new event type) needs a contract change first, so it is decided with this ticket. Today (after 0010) any Port rejection fails the turn.

- 2026-12-10 (agent, decision): the warning's wire form is an **Unavailable Notice** (CONTEXT): a templated, bilingual sentence appended to the Answer as a final `delta`, the same way the News-range notice already is. It is also appended to a post-Retrieval Refusal. There is no new event type and no contract change. Rules as built (`app.ts`):
  - Each Port call is wrapped. An `UpstreamError` drops that domain, logs `retrieval: upstream unavailable, answering without it` with `{ domain, error }`, and adds the domain to the notice.
  - `error {upstream_down}` only when every domain the Intent needs failed: food for `food_find`, news for `news_search` (unless it was a `stale_data` turn), alerts for `alerts_check`. Pinned Alerts are secondary. A `platform_help` intent always has its Help Card, so it never ends `upstream_down`.
  - Any other error from a Port is a bug and still ends the turn `error {internal}`.
  - A surviving domain with no results is a `no_results` Refusal, and its text still carries the notice.

- 2026-12-10 (agent): implemented; **left open** for the human/teammate items (0016 Food v0.5 live, 0017 News v2.4 live, 0018 Render deploy, then a first `eval:live` run).
  - Adapters: `server/upstream/http.ts` (`UpstreamError`, one GET with `AbortSignal.timeout`; the body is never read into an error), `food/http.ts`, `news/http.ts` (`q`, `q_alt`, `include_mentioned_districts`, `include_claims=false`; run time from `X-Query-Time`), `alerts/http.ts`. Each does a light shape check: a 200 that isn't the contract's shape is an `UpstreamError`, not a crash later. 4xx are upstream failures too (our bug or config, but the user gets `upstream_down`, never the upstream's message). Timeout: `CHAT_UPSTREAM_TIMEOUT_MS` (3 s).
  - Search Cache: `upstream/searchCache.ts`, an in-process LRU (200 entries, 5 min). Concurrent identical searches share one request, and failures are not cached. Alerts keep their 60 s Valkey cache.
  - Not done: the v0.4 pins/detail read for `food_detail` (no slice routes `food_detail` to Food yet).
  - Contract tests: `tests/upstream_adapters.test.ts` replays copies of the Docs-repo mocks in `tests/fixtures/contracts/` (`food_search*.json`, `news_search.json`, `news_map/mocks/alerts_list.json`) through a stubbed fetch. Refresh the copies when the Docs mocks change.
  - CORS: `cors.ts`, set by `CHAT_CORS_ORIGINS`. Origins are exact, or use one `*` limited to one host label, for Vercel previews scoped to the team: `https://*-<team-slug>.vercel.app`. A bare `*` is refused. `/health` carries the header for the panel's warm-up, and `Retry-After` is exposed.
  - Boot: `server.ts` wires the HTTP adapters when the base URLs are set. `NODE_ENV=production` (set in the Dockerfile) refuses to boot without the upstream URLs, CORS origins, `DATABASE_URL`, `VALKEY_URL` and `CHAT_ID_SALT`, and refuses any `CHAT_*_FIXTURE`. Bun's `idleTimeout` is now 75 s so a 60 s SSE stream isn't cut at Bun's 10 s default. `tests/boot.test.ts` spawns `bun server.ts` and gets `/health`.
  - Docker: `server/Dockerfile` (build context: the feature root) with an allowlist `.dockerignore`. Docker's classic builder ignores `!` patterns with a wildcard directory part, so each server directory is listed by name; `tests/dockerignore.test.ts` fails when a new one is missing. Checked locally in WSL Docker: 71 files in the image (no tests, eval, UI or docs). The production boot serves `/health` 200 with the CORS header, and a boot with missing config exits 1 naming the missing variables.
  - Keep-alive: `bun run db:keepalive` (`db/keepalive.ts`) reads `chat.schema_migrations`. On a migrated database it reports the count; on an unmigrated one it fails. Checked against a throwaway `postgres:17-alpine`: before `db:migrate` it failed, after it reported 2 migrations. A container test was added (`tests/containers/keepalive.test.ts`) but **not run here**: Bun isn't installed in this machine's WSL. Scheduling it is in 0018.
  - Eval: `eval/golden.ts` (zod schema), `eval/score.ts` (rules and gates), `eval/harness.ts` (runs each item through `createChatApp` and records the Plan and the Source blocks), `eval/run.ts` (`bun run eval:live`). Gates: citation validity 100% (an `error` or a `no_valid_citations` replace counts as a failure), routing ≥90% (intent set), refusals 100% on every expected-refused item. Reported only: P-code match (a district named next to its own upazila counts once, as the upazila), Answer Language, outcome, Source types, and Groq-judge groundedness (`CHAT_JUDGE_MODEL`, default `openai/gpt-oss-120b`; a judge failure counts as ungrounded). It exits 1 on a failed gate and 2 on missing config or a `pull_request` event. `EVAL_ONLY=bn-01,en-03` runs a subset. `tests/eval.test.ts` runs the same harness over fakes.
  - Golden set: 90 items (30 bn / 30 en / 30 Banglish). Each group covers food, news, alerts, help, travel/weather, out-of-scope, place ambiguity (Sreepur, Shibganj, Kaliganj), `stale_data` (news about next week), smalltalk and ≥2 injections. Every place mention was checked against `resolvePlace`. The intents for the new items (bn-25, en-25 help vs smalltalk; the travel items) are my best reading of the Planner prompt; adjust them after the first live run if the owner disagrees.
  - CI: no workflow change was needed. `eval/` is in the server `tsconfig` (typecheck), and the new unit tests run in `test:unit`. `eval:live` is not in CI. A nightly schedule would need the API keys as GitHub secrets: owner decision.
  - Tests: unit 220/220 (was 152), typecheck clean, UI 25/25, compliance grep clean locally.
