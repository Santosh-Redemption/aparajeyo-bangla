---
id: 0003
title: "Slice 1: tracer bullet — POST /api/v1/chat streams status→delta→done; GET /health"
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: [0001]
---

## What
Scaffold `src/features/chatbot/server/` (own `package.json`, `tsconfig`, `vitest` config, mirroring `food/api`). First behavioural test: posting `{question:"hi"}` returns an SSE stream `status(planning)` → `delta*` → `done{outcome:"answered"}`, using a fixture-replay Fake `LlmPort` that returns a `smalltalk` Plan. `GET /health` returns 200. Create the `contract/` zod schemas for the request and SSE events (from 0002 if it's ready, otherwise a minimal subset). Create `.github/workflows/chatbot.yml` running typecheck + tests.

## Why
Proves the whole path (Hono → pipeline → SSE) before any domain logic (ADR-0001, ADR-0010).

## Acceptance criteria
- [ ] One failing test written first, then the minimal code.
- [ ] The SSE event order is asserted by parsing the stream, not by snapshots.
- [ ] The request schema rejects a Question over 1,000 characters and History over 6 turns (`error{code:"bad_request"}` / 400).
- [ ] `index.ts` does not import `server/`.
- [ ] `.github/workflows/chatbot.yml` exists and runs the server tests.

## Comments

### 2026-12-09: Implemented, closing

TDD through one seam, agreed with the user: the in-process HTTP app, `createChatApp(deps).request()`, with the fixture-replay Fake `LlmPort`.

1. RED → GREEN: "hi" streams `status(planning)` → `sources` → `delta+` → `done{answered}`. The test parses the SSE and checks each event against `ChatSseEventSchema`.
2. RED → GREEN: a 1,001-character question gets `400 {error:{code:"bad_request"}}` before any stream opens.
3. History over 6 turns gets `400`; exactly 6 is accepted. These passed on first run, because the schema came from the contract in step 1. A mutation check confirmed the test fails when the limit is raised to 7.
4. RED → GREEN: `GET /health` returns `200`, `no-store`, and the contract body.

Deviation from this ticket's wording: the Docs-repo contract (0002) wins. The stream sends `sources` (empty) before any `delta`, and the request needs `context` and `visitor_id`. A bare `{question:"hi"}` gets `400`.

Files:
- `contract/schemas.ts`: request, Sources, SSE events, errors and health.
- `index.ts`: re-exports the contract only.
- `server/` (`app.ts`, `llm/{port,fake}.ts`, `errors.ts`, `clock.ts`, `server.ts`), plus `package.json`, `tsconfig.json` and `vitest.config.ts` at the feature root and in `server/`.
- `.github/workflows/chatbot.yml`: typecheck and tests; a check that client-safe code doesn't import `server/`; a forbidden-source grep; gitleaks.

Verified: 5/5 tests pass, server `tsc` is clean, root ESLint is clean on the chatbot folder, and the real `server.ts` was smoke-tested over a socket.

Not yet done:
- The CI lint job and the Postgres/Valkey containers. No slice uses them yet.
- `server.ts` runs only with `CHAT_LLM_FIXTURE` set until the real adapters land (slices 11–12).
