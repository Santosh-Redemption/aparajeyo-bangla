---
id: 0001
title: Check how food/api is excluded from root Next.js/tsc builds and plan the same for chatbot/server
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: []
---

## What
Before slice 1, find out (read-only) how `src/features/food/api/` is kept out of the root `next build`, `tsc --noEmit`, `eslint` and `bun test tests/unit`. Check `tsconfig.json` `exclude`, `eslint.config.mjs` ignores and `next.config.ts`. Decide whether `src/features/chatbot/server/**` (and `eval/**`) is covered by the same mechanism.

## Why
`server/` has its own `package.json`/`tsconfig` and Bun/Node-only dependencies. If the root build compiles it, Vercel builds break. Root config files are outside the write boundary (ADR-0003).

## Acceptance criteria
- [ ] Write a dated comment on this ticket recording the exact exclusion mechanism used for `food/api`.
- [ ] If no root change is needed, state so and close.
- [ ] If a root config line is needed, **ask the user first** with the exact one-line diff. Do not edit root files.

## Comments

### 2026-12-09 — Findings (read-only investigation)

**How `src/features/food/api/` is kept out of the root checks.** It is *not* excluded as a whole. Commit `eeb7e61` ("Fix Vercel type check for Food API") set this up:

| Root check | Mechanism for `food/api` |
|---|---|
| `tsc --noEmit` (`bun run typecheck`) | Root `tsconfig.json` `include` is `**/*.ts`. `exclude` lists only the Bun-only files: `src/features/food/api/tests`, `src/features/food/api/vitest.config.ts`, `src/features/food/api/server.ts`, `src/features/food/api/internal.ts` (uses `Bun.serve`), plus `src/features/food/scripts` and `src/features/food/perf`. **The rest of `food/api/*.ts` is compiled on purpose**, because `foodService.ts` imports the `FoodApiApp` Hono RPC type. |
| Dependencies for that | The packages in the `app.ts` import graph (`hono`, `@hono/zod-validator`, `@opentelemetry/*`, `@sentry/bun`, `ioredis`, `postgres`) were **copied into the root `package.json`**, because Vercel installs only the root manifest. |
| `next build` | Nothing in `next.config.ts`. Next bundles only what `src/app` imports, and nothing there imports `food/api`. The type-check step of `next build` uses the root `tsconfig.json`, so it uses the same excludes as above. |
| `eslint` | No ignore. `eslint.config.mjs` `globalIgnores` covers only `.next/`, `out/`, `build/`, `next-env.d.ts`, `public/maplibre/`, `playwright-report/`, `test-results/`. `food/api` **is linted** by the root config. |
| `bun test tests/unit` | Implicit: the path argument limits discovery to root `tests/unit/`. Feature test folders are never collected. |

**Is `chatbot/server/**` (and `eval/**`) covered?** No. Nothing in the root config mentions `chatbot`, so the root `**/*.ts` include would type-check `server/` and `eval/`. These hold Bun globals, `bun:test`/vitest and server-only deps (LLM SDKs, `@types/bun`) that are not in the root `package.json`, so `tsc --noEmit` and the Vercel `next build` would break.

**Recommendation: don't copy the food pattern.** Excluding file by file and duplicating deps at the root is fragile. Exclude the two directories instead. The UI only needs the wire contract (request and SSE event zod schemas). That contract lives **outside** `server/` (e.g. `src/features/chatbot/contract/`, depending only on root `zod`) and both sides import it. This also enforces ADR-0003's "`index.ts` never imports `server/`".

- ESLint: no change needed. The root config has no import-resolution rules that would fail on server-only packages.
- `bun test tests/unit`: no change needed.
- `next.config.ts`: no change needed.

**Root change needed (awaiting user approval, not applied):**

```diff
--- a/tsconfig.json
+++ b/tsconfig.json
@@ "exclude": [
     "src/features/food/scripts",
-    "src/features/food/perf"
+    "src/features/food/perf",
+    "src/features/chatbot/server",
+    "src/features/chatbot/eval"
   ]
```

Ticket stays open until the user approves and applies (or delegates) this change. Slice 0003 should put the request/SSE zod schemas outside `server/`.

### 2026-12-09: Approved and applied, closing

The user approved the exclude during ticket 0003, and the two lines were added to the root `tsconfig.json`. Root `tsc --noEmit` reports no errors under `src/features/chatbot/`, so `contract/` and `index.ts` compile with the root `zod`. The root typecheck still fails, but its 63 errors are all pre-existing and outside the chatbot: the local install is missing `@playwright/test` and some `next` types.
