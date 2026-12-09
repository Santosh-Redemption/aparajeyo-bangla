---
id: 0006
title: "Slice 4: ChatPanel UI — streaming bubbles, source chips, deep-link adapter, cold-start state"
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: [0005]
---

## What
In `src/features/chatbot/ui/`: `ChatPanel`, `useChatStream` (fetch + SSE parser), `useChatDeepLink` (the host passes a `navigate(url)` callback; the panel never touches the map store), `chat_visitor_id` in `localStorage`, History capped at 6 turns, the cold-start flow (`GET /health` on open; "waking up (≈30–60 s)" after 1.5 s; draft kept), partial-answer + retry on stream drop, the "don't share personal info" notice, and the ODbL footer when Food Sources are present. Export from `src/features/chatbot/index.ts`. Tests: `bun test` + `happy-dom`.

## Why
Makes the feature demoable and lets the Map UI owner mount it in one line (ADR-0003).

## Acceptance criteria
- [x] Source chips render from the `sources` event before the answer text finishes.
- [x] Clicking a chip calls `navigate` with the server-built deep link.
- [x] `replace` swaps the bubble's text; `error{busy|rate_limited}` shows a friendly bilingual message.
- [x] UI strings in both `bn` and `en`, following the host's `lang`.
- [x] `index.ts` stays client-safe (no `server/` imports); no edits outside `src/features/chatbot/**`.
- [x] A one-line mount snippet for the Map UI owner is written into ticket 0019.

## Comments

### 2026-12-09: Implemented, closing

Built test-first (`bun test` + `happy-dom`, run with `bun run test:ui` from `src/features/chatbot/`): 25 tests pass. ESLint is clean on `ui/` and `index.ts`, and the root `tsc` reports no errors in `src/features/chatbot/`.

Files in `ui/`:
- `sse.ts`: SSE parser over a fetch body. It handles chunk splits, CRLF (including a `\r\n` split across chunks) and `: ping` comments, and skips non-JSON data.
- `chatClient.ts` (`streamChat`): the POST, typed events and unknown event names ignored. Pre-stream JSON errors (with `retry_after_s` from the body or the `Retry-After` header), network faults and streams that end without `done` all become one `error` event (contract §7.2).
- `useChatStream.ts`: conversation state; History is the last 6 *completed* turns, using the text the user saw and capped at 2,000 chars. One request at a time: a new question aborts the previous one, whose bubble is marked `stopped`. Retry re-sends the stored request unchanged.
- `ChatPanel.tsx` + `AnswerText.tsx`: source chips from `sources`, `[n]` links (a `[n]` without a Source stays plain text), `replace`, clarification options (each sends `reply` as the next question), bilingual status, error and Retry text, the privacy notice and the attribution footer. The footer lists the cited Sources' attributions plus every Food Source's attribution, because the chip itself shows OSM/Overture data.
- `useWarmup.ts`: `GET /health` when the panel opens. After 1.5 s the "waking up (≈30–60 s)" banner appears. It retries every 3 s and gives up after 90 s ("unreachable"; sending is enabled again). Send is disabled while waking, and the draft is kept.
- `useChatDeepLink.ts`: `open(source)` passes the relative `/?…` link to the host's `navigate` and rejects anything else (`//host`, absolute, backslash).
- `visitorId.ts`: `chat_visitor_id`, 16 random chars with a `v_` prefix. It falls back to memory when storage is blocked.
- `i18n.ts`: `bn` and `en` strings.

Notes:
- React and react-dom come from the repo root's `node_modules` and are never installed in the feature package, so the Map bundle keeps a single React. The feature package adds only `happy-dom` and `@happy-dom/global-registrator` as devDependencies. `bunfig.toml` limits `bun test` to `ui/`. The preload `ui/tests/setup.js` is plain JS, so the host's `tsc` doesn't need happy-dom types.
- Tests use `node:test`/`node:assert`, like the root `tests/unit`, so the host `tsc` can type-check them without `bun-types`.
- **Follow-up (outside the write boundary):** `.github/workflows/chatbot.yml` doesn't run the UI tests yet. A `ui` job needs `bun install --frozen-lockfile` at the repo root (for React) and in `src/features/chatbot`, then `bun run test:ui` in `src/features/chatbot`.
- `rate_limited` and `busy` show a message without Retry (no auto-retry before `Retry-After`, contract §4.1). `upstream_down` and `internal` offer Retry.

