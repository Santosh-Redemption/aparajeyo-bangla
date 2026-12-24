# ADR-0008: Stateless conversation; anonymized metrics only

- **Status:** Accepted (2026-12-09)

## Decision
- The server keeps **no session state**. The client sends the last ≤6 turns within a token budget, plus Map Context.
- Users are anonymous: no login (Better Auth is Phase 4). Identity for rate limits only: `chat_visitor_id` (random, in `localStorage`) + client IP.
- **Stored metrics only:** intents, domains, Turn Outcome, refusal reason, provider/model, latency, token usage, timestamp, and a hashed Visitor ID. **No raw Question text, no Answer text, no IP, no PII.** Retention is 90 days in `chat.request_metrics`.
- Golden-set growth comes from the owner's own testing, not user traffic.

## Consequences
- The UI keeps the conversation in page memory only, so closing the panel doesn't lose it. A reload or "New chat" clears it. It is never written to browser storage.
- A defensible privacy position on free-tier models, and nothing sensitive at rest.
- Real-world failures can't be replayed. Debugging relies on metrics plus reproduction.
