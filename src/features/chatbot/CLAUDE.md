# Chatbot (`rag_chatbot`) — Claude Code Rules

1. **Write Boundary:** Edit ONLY `src/features/chatbot/**` and (when asked) `contracts/rag_chatbot/**` in the Docs repo. Never modify `src/features/food/**`, News, Travel, Weather, Map UI files, or repo-root config files without explicit permission.
2. **Read Access:** You MAY inspect `Aparajeyo_PRD.md`, `contracts/**`, and public surfaces (`index.ts`, `types.ts`, API route definitions, DB schemas) across the repo read-only to understand platform data sources.
3. **Never Read:** `.env*`, `node_modules/`, `.next/`, `src/features/food/data/`, `Aparajeyo_PRD.pdf`, or any secrets/dumps.
4. **Git:** Never create/switch branches, commit, or push unless explicitly instructed by the user.
5. **TDD:** Vertical slices only (1 failing behavioral test -> minimal production code). Mock only external LLM/embedding APIs and raw network faults; run Postgres/Valkey as real containers.
6. **Compliance:** Zero Google Places data, zero YouTube `search.list`, strict ODbL isolation (one-way FKs into `public.places`, never mix UGC/derived embeddings into OSM/Overture tables), HDX COD-AB v03 P-codes (`ADM2_PCODE`/`ADM3_PCODE`) for districts/upazilas, no committed secrets.

## Agent skills

All agent docs, `CONTEXT.md`, ADRs, specs and tickets live in `src/features/chatbot/docs/agents/`. Never create them at the repo root.

### Issue tracker

Local markdown files in `src/features/chatbot/docs/agents/issues/`. See `src/features/chatbot/docs/agents/issue-tracker.md`.

### Triage labels

Default set: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `src/features/chatbot/docs/agents/triage-labels.md`.

### Domain docs

Single context: `src/features/chatbot/docs/agents/CONTEXT.md` plus ADRs in `src/features/chatbot/docs/agents/adr/`. See `src/features/chatbot/docs/agents/domain.md`.