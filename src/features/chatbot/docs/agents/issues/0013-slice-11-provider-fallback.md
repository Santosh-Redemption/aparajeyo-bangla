---
id: 0013
title: "Slice 11: Gemini and Groq LlmPort adapters with fallback and timeouts"
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: [0012]
---

## What
Thin `fetch` adapters: Gemini REST (Planner: JSON output, `thinking_level: "MINIMAL"`; Composer: streaming) and Groq OpenAI-compatible (Planner: `temperature: 0`, JSON; Composer: streaming). Fallback on 429/5xx, Planner 4 s timeout, Composer first-token 6 s timeout. **No switch after the first `delta`**; a mid-stream failure → `error{upstream_down}`. Model IDs from config (`CHAT_PLANNER_MODEL`, `CHAT_COMPOSER_MODEL`, `CHAT_PLANNER_FALLBACK_MODEL`, `CHAT_COMPOSER_FALLBACK_MODEL`). `done` reports the provider and model. Both providers' calls are counted in the Ledger.

## Why
Free-tier resilience (ADR-0007). Only external LLM HTTP is mocked here (raw network faults via a local stub server).

## Acceptance criteria
- [x] Check the parameters (`thinking_level`, temperature handling, JSON mode, streaming format) against current Gemini and Groq API docs before coding; record findings in a comment.
- [x] Gemini 429 → Groq answers, and `done.provider = "groq"`.
- [x] Gemini stalls >6 s before first token → Groq is used.
- [x] Failure after the first `delta` → `error`, with no second provider call.
- [x] Malformed Planner JSON → one re-ask on the same provider, then fallback.

## Comments

**2026-12-10 (agent): provider docs checked before coding.**
- Gemini (generateContent docs, thinking and structured-output guides): `generationConfig.thinkingConfig.thinkingLevel: "MINIMAL"` is the default and lowest level on `gemini-3.5-flash-lite`. Thinking can't be turned off; parts with `thought: true` are skipped. `temperature`/`topP`/`topK` are ignored on this model and will return 400 in future ones, so none is sent. JSON uses `responseMimeType: "application/json"` + `responseJsonSchema`, with nullable fields as `anyOf [..., {type: null}]`. The Composer uses `:streamGenerateContent?alt=sse` (data-only SSE of `GenerateContentResponse`). Usage = `promptTokenCount` in, `candidatesTokenCount + thoughtsTokenCount` out. Auth is `x-goog-api-key`. The docs now point new code to the Interactions API; `generateContent` is still documented and is what we use.
- Groq (API reference, structured outputs, reasoning): the Planner uses `temperature: 0` + `response_format: {type: "json_schema", json_schema: {name, strict: true, schema}}`. `strict` is supported on both gpt-oss models and needs every property required and `additionalProperties: false` (a unit test enforces this on the generated schema). Structured outputs can't stream, so the Composer streams plain text. `reasoning_effort: "low"` and `include_reasoning: false` (`reasoning_format` is unsupported on gpt-oss). The stream is data-only SSE ending in `[DONE]`; usage comes from the last chunk's `x_groq.usage` (or `usage`). Unverified: whether streaming usage is still under `x_groq`. Both are read, and missing usage counts as 0.

**2026-12-10 (agent): implemented; closing.**
- `server/llm/`: `http.ts` (the `LlmProvider` seam, `ProviderError`, POST/SSE plumbing), `gemini.ts`, `groq.ts`, `planSchema.ts` (one zod schema → validation + provider JSON Schema), `prompts.ts` (real Planner and Composer prompts), `providers.ts` (the fallback chain: `providerLlm`). `server.ts` builds it from `GEMINI_API_KEY` / `GROQ_API_KEY` and the four `CHAT_*_MODEL` env vars. `CHAT_LLM_FIXTURE` remains for local replay.
- Rules as built:
  - Fall back on 429, 5xx, a network fault, a 4 s Planner timeout (per request), no Composer text within 6 s, or an empty stream. Any other 4xx is treated as a bug or config error, so the turn ends `error {upstream_down}` with no fallback.
  - A malformed Plan (not JSON, off-schema, no Intent, a bad date) gets one re-ask on the same provider, then the next provider is tried. More than 2 Intents keep the first 2.
  - `compose()` resolves only after the first text. A break or a 6 s stall after that becomes `error {upstream_down}`, and no other provider is called.
- Ledger: `reserve()` covers each turn's first Planner request and `record()` the first Composer request, as before. Every extra Provider Attempt (fallback or re-ask) is recorded too, including on turns that end `upstream_down`. Metrics rows on `error` now carry the last provider and model and the stages reached.
- Non-LLM failures (e.g. a Port rejecting) now end the stream with `error {internal}` instead of closing it silently. Issue 0014 still owns the partial-degradation decision.
- Tests: `server/tests/providers.test.ts` (28, through `createChatApp(...).request()` with a stubbed fetch, so there are no live calls) + 5 container tests (Ledger counts, metrics rows). Unit: 152/152 green, typecheck clean. **The container tests were not run here (no Docker on this machine).** Run `bun run test:containers` in WSL/CI.
- Deviation, needs owner OK: CONTEXT said "the Planner never sees a clock". It now gets today's BST date (the request for this slice), so dates like "5 December" can become absolute ranges. Relative codes are still preferred for today/yesterday/this week. CONTEXT is updated.
- Follow-ups: live prompt quality is still unmeasured (the `eval:live` harness belongs to 0014). The fallback chain has no circuit breaker: during a Gemini outage each request waits for Gemini's 429/5xx (or timeout) before Groq answers.
