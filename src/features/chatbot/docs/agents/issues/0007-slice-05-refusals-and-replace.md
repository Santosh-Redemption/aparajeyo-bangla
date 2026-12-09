---
id: 0007
title: "Slice 5: templated Refusals (unsupported domain, no results, stale) and replace on zero valid citations"
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: [0006]
---

## What
- `unsupported_domain` (Travel/Weather) → bilingual "coming soon" template, **no Composer call**, reason derived from the same hidden-status semantics as `src/config/dataStatus.ts` (mirrored in config, not imported).
- Empty Retrieval → `no_results` template, no Composer call.
- `stale_data` → News outside the requested range / Food `dataset_version` surfaced.
- A factual Answer ending with zero valid `[n]` → `replace{reason:"no_valid_citations"}`.
- `out_of_scope` (e.g. coding help, other countries) → template.

## Why
Strict refusal instead of ungrounded answers (ADR-0004).

## Acceptance criteria
- [x] The Fake `LlmPort` asserts the Composer is **not** called for each templated Refusal.
- [x] `done.outcome` is `refused` with the correct reason.
- [x] Smalltalk and help answers are exempt from the zero-citation rule.

## Comments

### 2026-12-10: Implemented, closing

Built test-first through `createChatApp(deps).request()`: `server/tests/refusals.test.ts` (15 tests). The server suite has 60 passing tests and `tsc` is clean.

- `server/refusals/dataStatus.ts` mirrors the hidden-status semantics of `src/config/dataStatus.ts` for `travel` and `weather` (both `hidden`). It does not import that file. A hidden domain gets the "coming soon" template.
- `server/refusals/templates.ts` holds the bilingual templates. The Bangla Weather text matches the contract mock `chat_stream_refused.json`. The English `no_valid_citations` text matches `chat_stream_replaced.json`.
- `app.ts`: `unsupported_domain`, `out_of_scope`, `no_results` and `stale_data` send `sources: []`, the template as one `delta`, then `done(refused)` with `llm_calls: 1` and the Planner's provider and model. The Composer is not called; every test asserts `composeInputs` is empty.
- `no_results` applies when a factual Plan retrieves no Source. Smalltalk and help without a card still go to the Composer.
- `grounding/citationGuard.ts` gains `hasValidCitation`. A factual Answer (any Intent other than `smalltalk` or `platform_help`) with no valid `[n]` ends with `replace{reason:"no_valid_citations"}` and then `done(refused)`.
- The Plan gains `unsupported_domain` (`travel` or `weather`) and `time_range` (`{from, to}`, BST `YYYY-MM-DD`).
- `stale_data` (Food): the Plan's `time_range.from` is later than the Food response's `dataset_version`. The template shows that version, in Bangla digits for `bn`.

Notes:
- The News trigger for `stale_data` (a News search outside the requested range) is not built. It lands with ticket 0010 and reuses `time_range`.
- When the Food search returns no items, `no_results` wins over `stale_data`, because no `dataset_version` is read from an empty result. Revisit if the golden set needs it.
- The Planner prompt must emit `unsupported_domain` and `time_range`. That lands with the real adapters (ticket 0014).
- `.github/workflows/chatbot.yml` now has a `test-ui` job. It runs `bun install --frozen-lockfile` at the repo root and in `src/features/chatbot`, then `bun run test:ui`. This closes the follow-up from ticket 0006.

