---
id: 0008
title: "Slice 6: ambiguous place name triggers a Clarification listing candidates"
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: [0007]
---

## What
When the Gazetteer returns `ambiguous` (an upazila name shared by several districts, or a district/upazila name collision), reply with a Clarification listing candidates as "Name (District)" in the Answer Language, `done.outcome:"clarified"`, without calling the Composer. The candidate's P-code is carried in the response so the next turn can resolve it via History. The Planner's own `clarify` (ambiguous intent) follows the same path.

## Why
Never guess locations (ADR-0005).

## Acceptance criteria
- [x] A real duplicate upazila name from `gazetteer.json` produces a Clarification with all candidates.
- [x] A follow-up turn naming one candidate resolves to its exact ADM3 P-code.
- [x] Unknown place → falls back to the Default Scope, or national, with no error.

## Comments

### 2026-12-10: Implemented, closing

Built test-first through `createChatApp(deps).request()`: `server/tests/clarification.test.ts` (18 tests). The server suite has 78 passing tests, `tsc` is clean, and the UI suite (25) still passes.

- `resolver.ts`: `resolveScope` returns `scoped` (place or national) or `ambiguous` (candidates). It runs once, after the templated Refusals and before Retrieval. An ambiguous mention is first narrowed by a district that another mention resolves to (`["Kaliganj", "Gazipur"]`). If it stays ambiguous, the turn is clarified, even when another mention resolves ("never guess", ADR-0005).
- `clarification.ts`: templated, bilingual. A place option is labelled `"Kaliganj, Gazipur"` (upazila) or `"Sherpur district"` / `"শেরপুর জেলা"` (district). `reply` is the label in the Answer Language and `pcode` is the candidate's P-code. The text is "Which Kaliganj do you mean?" / "কোন … বোঝাচ্ছেন?", or a generic "Which place…" when the candidates' names differ. Options are capped at 5; the real Gazetteer's largest set is 4 (Kaliganj).
- `gazetteer/resolve.ts`: a **Qualified Place** (`"Name, District"`, `"Name district"`) resolves to exactly one P-code, so picking an option resolves to its ADM3 or ADM2 on the next turn.
- `app.ts`: `clarified` sends `sources: []`, the question as one `delta`, then `done` with the `clarification`, `llm_calls: 1` and the Planner's provider. There is no Composer call and no Port call. Refusals and Clarification share one `templated()` helper.
- The Planner's `clarify` (`{ reason: "ambiguous_intent", options: [{label_en, label_bn}] }`) takes the same path with `kind: "intent"` and `pcode: null`. With fewer than 2 readings it is ignored, because the contract needs 2 to 5.
- The Planner now receives History (`PlanInput.history`) with `[n]` stripped (contract §2.1). Without it, a follow-up such as "Kaliganj, Gazipur" would lose the original Intent.
- `CONTEXT.md`: `Plan` documents `time_range` (from 0007) and `clarify`, the Clarification entry is sharpened, and **Qualified Place** is added.

Notes:
- Unknown places already fell back to the Default Scope or national (ticket 0005); that is now covered here too.
- Candidate order follows the Gazetteer (districts first, then by P-code), so the contract mock `chat_stream_clarified.json` (Sylhet before Noakhali) is an illustration, not a byte-for-byte fixture.
- The Planner prompt must emit `clarify` and a "Name, District" Place Mention for a reply. That lands with the real adapters (ticket 0014).
- Lockfiles: `src/features/chatbot/bun.lock` and `server/bun.lock` both pass `bun install --frozen-lockfile` on Bun 1.4.4. The whole `src/features/chatbot/` folder is still untracked, so the lockfiles must be committed with it for the CI `test-ui` job.

