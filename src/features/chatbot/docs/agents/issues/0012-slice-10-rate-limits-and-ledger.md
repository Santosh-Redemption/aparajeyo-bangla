---
id: 0012
title: "Slice 10: per-visitor/IP rate limits in shared Valkey and the Daily LLM Ledger in Postgres"
labels: [ready-for-agent]
status: open
parent: prd-0001
blocked_by: [0011]
---

## What
- `RateLimitPort` via `ioredis` on real `valkey/valkey:8.1-alpine` (testcontainers): `chat:rl:{visitor|ip}:…` keys, every key with a TTL; default 10/min and 60/day.
- `LedgerPort` on real `postgres:17-alpine`: `server/db/migrations/` creating the `chat` schema with `llm_daily_ledger` and `request_metrics` (90-day retention). Checked **before** the Planner call → `error{busy}`.
- Degraded Ledger: if Postgres is unreachable, a per-instance in-memory cap + warning log.
- Valkey down → in-memory rate limiting.
- Move the alerts 60 s cache to Valkey (`chat:alerts:list`).
- Client IP from `X-Forwarded-For` trusting exactly one hop.
- Anonymized metrics row per request (ADR-0008).

## Why
$0 budget guardrails and shared-Valkey hygiene (ADR-0003, ADR-0007).

## Acceptance criteria
- [x] 11th request in a minute → `rate_limited`; the Fake LLM is not called.
- [x] Ledger at cap → `busy` before any LLM call.
- [x] Stopping the Postgres container mid-test → the Degraded Ledger is used, and requests still succeed until the local cap.
- [x] A test asserts that every key written has the `chat:` prefix and a TTL.
- [x] `request_metrics` holds no question text, answer text or IP.
- [ ] CI workflow runs these container tests within the 3.4 GiB budget.

## Comments

**2026-12-10 (agent):** Implemented; 14 container tests in `server/tests/containers/` (vitest project `containers`, real `postgres:17-alpine` + `valkey/valkey:8.1-alpine`), 138/138 server tests green in WSL. The CI criterion stays open until `chatbot.yml` has run on GitHub: a local simulation of its steps peaked at 153 MiB for the test process + 576 MiB of capped containers.
- Keys: `chat:rl:{visitor|ip}:{m|d}:<hash>` (salted SHA-256, `CHAT_ID_SALT`) and `chat:alerts:list` (60 s). `kv/valkey.ts` throws on any key outside `chat:`.
- Ledger: `reserve()` before the Planner (atomic conditional upsert), `record()` for the Composer. Degraded cap = `floor(CHAT_LLM_DAILY_CAP × CHAT_DEGRADED_LEDGER_FRACTION)` (defaults 500 × 0.25), per BST day, per instance.
- Metrics: written for every streamed turn and for `busy`; not for `rate_limited` (a flood of denials must not become a flood of writes). Retention: the first write of each instance, then once a day, deletes rows older than 90 days.
- Migrations: `server/db/migrations/` (dbmate format), applied by `bun run db:migrate` (tracks `chat.schema_migrations`). For 0018: Supabase needs `prepare: false` (set in `server.ts`) and a `CHAT_ID_SALT` secret.
- Follow-ups: while Postgres is down every request still tries it first (up to `connect_timeout` 3 s); a short circuit breaker would remove that latency.
