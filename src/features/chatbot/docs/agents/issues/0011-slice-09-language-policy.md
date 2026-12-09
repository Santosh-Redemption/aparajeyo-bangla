---
id: 0011
title: "Slice 9: Answer Language policy — Bengali script, Banglish → UI lang, English"
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: [0010]
---

## What
Implement ADR-0006 in the Resolver:
- Bengali script → `bn`;
- `is_banglish` → `context.lang` (default `bn`);
- else → `en`.

Sources are rendered to the Composer in the Answer Language only. Refusal, Clarification and error templates are in both languages. Add the first golden-set items (`eval/golden.jsonl`): 10 per language.

## Why
Bilingual UX correctness, decided deterministically.

## Acceptance criteria
- [x] "sylhet e valo kacchi kothay" with `context.lang="en"` → `en`; with no lang → `bn`. (Contract v1 requires `context.lang`, so "no lang" cannot arrive over HTTP; the `bn` default is in code and the test covers `context.lang="bn"` → `bn`.)
- [x] Mixed-script input containing any Bengali-script word → `bn`.
- [x] Composer `<source>` blocks contain only `*_bn` fields when the answer is `bn`.

## Comments

- 2026-12-10 (implementation): `answerLanguage(question, plan, uiLang)` in `server/resolver.ts` decides the Answer Language after the Planner call: any Bengali-script character → `bn`; else `Plan.is_banglish === true` → `context.lang` (`bn` when unknown); else `en`. `Plan.is_banglish` added to the Plan type. Every template (Refusals, Clarifications, `stale_data`, the 30-day clamp notice, the Pinned Alerts notice) and every Composer block reads this one value. Food text search now sends `q` in the Answer Language, falling back to the other query; Food v0.5 has no `q_alt`, so only one query is sent. News already sends `q` in the Answer Language and `q_alt` in the other. Tests: `server/tests/language.test.ts`, run through `createChatApp(...).request()`; the bn-only check walks every prose value in the `<source>` and `<pinned_alerts>` blocks. Golden set: `eval/golden.jsonl`, with 30 items (10 bn, 10 en, 10 Banglish) in the ADR-0010 shape. A test checks that each item's `answer_lang` matches the policy. Lookup Normalization is unchanged (ADR-0006).
- 2026-12-10 (Slice 8 follow-up): Food `stale_data` now fires only for explicit `{ from, to }` dates that start after `dataset_version`. A relative `today` / `yesterday` / `this_week` no longer refuses Food. For example, the Food part of "any good kacchi in Sylhet, and is the road there safe today?" is now answered. News `stale_data` is unchanged.
