---
id: 0018
title: Provision chatbot Supabase project, Render US service and secrets
labels: [ready-for-human]
status: open
parent: prd-0001
blocked_by: []
---

## What
- Create a new Supabase Free project for the chatbot; apply the `chat` schema migrations (from 0012).
- Create a Render US web service from `src/features/chatbot/server/Dockerfile`.
- Set env vars on Render: `DATABASE_URL`, `VALKEY_URL` (the existing shared instance), `GEMINI_API_KEY`, `GROQ_API_KEY`, model IDs, upstream base URLs, CORS origins, daily caps.
- Set `NEXT_PUBLIC_CHAT_API_BASE_URL` on Vercel.

## Why
Credentials and dashboards are human-only (ADR-0003). Secrets are never committed.

## Acceptance criteria
- [ ] `GET /health` on the Render URL returns 200.
- [ ] The keep-alive schedule is configured.

## Comments

- 2026-12-10 (agent, from 0014): what the service needs, as built.

  **Render web service** (region: US / Oregon or Ohio, not Singapore: ADR-0003)
  - Docker, Dockerfile path `src/features/chatbot/server/Dockerfile`, build context `src/features/chatbot`. The image sets `NODE_ENV=production`.
  - Health check path `/health`. Render sets `PORT`.
  - Pre-deploy (or once by hand): `bun run db:migrate` from `src/features/chatbot/server` with `DATABASE_URL` set.

  **Required** (a production boot exits 1 and names any that are missing):

  | Variable | Value |
  | :--- | :--- |
  | `GEMINI_API_KEY` and/or `GROQ_API_KEY` | Primary / fallback LLM keys. Set both, so fallback exists |
  | `FOOD_API_BASE_URL` | Food API origin (Render), e.g. `https://<food-api>.onrender.com`. Needs Food v0.5 search live (0016) |
  | `NEWS_API_BASE_URL` | News API origin (Railway), e.g. `https://news-api-production-….up.railway.app`. Needs News v2.4 search live (0017) |
  | `ALERTS_API_BASE_URL` | Origin serving `GET /api/v1/alerts` (v2.3): normally the same News API origin |
  | `CHAT_CORS_ORIGINS` | `https://aparajeyobangla.live,https://*-<vercel-team-slug>.vercel.app,http://localhost:3000` (add `https://www.aparajeyobangla.live` if that host serves the Map). Use the team slug from the Vercel preview URLs; never a bare `*` |
  | `DATABASE_URL` | The chatbot Supabase project, transaction pooler URL (port 6543) |
  | `VALKEY_URL` | The existing shared Render Key Value (internal URL) |
  | `CHAT_ID_SALT` | A random secret, ≥32 chars (`openssl rand -hex 32`). Changing it resets rate-limit keys and breaks metrics continuity |

  **Optional** (defaults in brackets): `CHAT_PLANNER_MODEL` / `CHAT_COMPOSER_MODEL` [`gemini-3.5-flash-lite`], `CHAT_PLANNER_FALLBACK_MODEL` [`openai/gpt-oss-20b`], `CHAT_COMPOSER_FALLBACK_MODEL` [`openai/gpt-oss-120b`], `CHAT_UPSTREAM_TIMEOUT_MS` [3000], `CHAT_RATE_LIMIT_PER_MINUTE` [10], `CHAT_RATE_LIMIT_PER_DAY` [60], `CHAT_LLM_DAILY_CAP` [500], `CHAT_DEGRADED_LEDGER_FRACTION` [0.25]. `RENDER_GIT_COMMIT` is set by Render and reported by `/health`.

  **Never set in production**: `CHAT_LLM_FIXTURE`, `CHAT_FOOD_FIXTURE`, `CHAT_NEWS_FIXTURE`, `CHAT_ALERTS_FIXTURE` (the boot refuses them).

  **Vercel**: `NEXT_PUBLIC_CHAT_API_BASE_URL` = the Render service URL.

  **Keep-alive** (Supabase Free pauses after ~7 days idle): run `bun run db:keepalive` (in `src/features/chatbot/server`, with `DATABASE_URL`) once a day. It exits 1 if the chat schema isn't there. Options:
  - a GitHub Actions `schedule` job with `DATABASE_URL` as a repository secret (free);
  - a Render Cron Job (paid).

  **eval:live** (manual, or nightly if you add secrets): `bun run eval:live` from `src/features/chatbot/server` with the LLM keys and the three upstream base URLs.
