# ADR-0007: Free-tier LLM providers, fallback rules and quota guardrails

- **Status:** Accepted (2026-12-09)

## Decision
- **Budget:** $0/month (free tiers only).

| Role | Primary | Fallback |
|---|---|---|
| Planner | Gemini `gemini-3.5-flash-lite` (`thinking_level: "MINIMAL"`, JSON output) | Groq `openai/gpt-oss-20b` (`temperature: 0`, JSON output) |
| Composer | Gemini `gemini-3.5-flash-lite` | Groq `openai/gpt-oss-120b` (stronger Bangla prose) |

- All model IDs and parameters are configuration: `CHAT_PLANNER_MODEL`, `CHAT_COMPOSER_MODEL`, `CHAT_PLANNER_FALLBACK_MODEL`, `CHAT_COMPOSER_FALLBACK_MODEL`. Per the owner, `gemini-3.5-flash-lite` ignores custom `temperature`. Verify parameter behaviour against current provider docs when implementing the adapters (slice 11).
- **Clients:** thin `fetch` adapters behind `LlmPort` (Gemini REST, Groq OpenAI-compatible). No provider SDKs, no Vercel AI SDK.
- **Fallback triggers:** HTTP 429/5xx, Planner timeout 4 s, Composer first-token timeout 6 s. **No provider switch after the first `delta`.** A mid-stream failure becomes `error`, and the client offers retry.
- **Quota guardrails:**
  1. per-visitor and per-IP rate limits in Valkey (default 10/min, 60/day) → `rate_limited`;
  2. a global **Daily LLM Ledger** in the chatbot's Supabase, checked before the Planner call → `busy` when exhausted;
  3. **Degraded Ledger:** if Supabase is unreachable, a per-instance in-memory cap (a conservative fraction of the real one) plus a warning log.
- **Privacy notice:** the panel tells users not to share personal information, because free-tier providers may use prompts for training.

## Consequences
- Composer quality in Bangla is the main risk. Switching the Composer to a larger Gemini Flash model is decided by `eval:live` results, not up front.
- Cloudflare Turnstile is the documented next step if quota abuse appears.
