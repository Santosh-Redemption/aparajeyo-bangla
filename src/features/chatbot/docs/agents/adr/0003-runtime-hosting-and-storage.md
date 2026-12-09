# ADR-0003: Separate Hono/Bun Chat Service on Render US; own Supabase; shared Valkey

- **Status:** Accepted (2026-12-09)

## Decision
- **Runtime:** a self-contained Hono/Bun service in `src/features/chatbot/server/`, with its own `package.json`, `tsconfig` and `Dockerfile`, mirroring `src/features/food/api/` patterns (config, rate limiting, Valkey client, observability). It is deployed as its own **Render US** service: Gemini rejected Render Singapore egress IPs (Food progress report), and long SSE streams avoid Vercel function limits.
- **Client:** `ChatPanel` + `useChatDeepLink` exported from the client-safe `src/features/chatbot/index.ts`. The Map UI owner mounts it in one line. `index.ts` never imports `server/`.
- **Database:** a **separate Supabase Free project** for the chatbot (`chat` schema) holding only `llm_daily_ledger` and `request_metrics` (90-day retention). Links to Food are soft `place_id` values, never cross-DB foreign keys. A daily keep-alive ping keeps the project from pausing (Free pauses after ~7 days idle).
- **Cache / rate limits:** **share the existing Free Render Key Value (Valkey, 25 MB, US)** with Food. Only one Free instance is allowed per workspace.
  - Keys are strictly `chat:*`, every key has a TTL, and the total stays under ~1 MB.
  - Only rate-limit counters and the 60 s alerts-list cache go there.
  - Food/News search results use an **in-process LRU** (≤200 entries, 5-minute TTL).
  - Client: `ioredis`. If Valkey is unreachable, limits fall back to in-memory counters (fail open but bounded).
- **Wiring:** `NEXT_PUBLIC_CHAT_API_BASE_URL`; CORS allowlist `https://aparajeyobangla.live`, Vercel preview origins, `localhost`; client IP from `X-Forwarded-For`, trusting exactly one proxy hop.
- **Cold starts:** opening the panel sends `GET /health`. If it isn't warm within ~1.5 s, the UI shows "waking up (≈30–60 s)" and keeps the draft.

## Consequences
- The chatbot's storage can't hurt Food's 500 MB budget.
- Shared Valkey: chat keys could evict Food keys under memory pressure. This is mitigated by the size budget and by confirming `maxmemory-policy` is `volatile-lru`/`allkeys-lru` (human ticket).
- Render Free spin-down is a visible UX cost, handled in the UI.
