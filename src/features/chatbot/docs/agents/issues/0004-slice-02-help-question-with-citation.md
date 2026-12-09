---
id: 0004
title: "Slice 2: platform-help question answered from a cited Help Card"
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: [0003]
---

## What
"What is the Trust Score?" → Plan `{intents:[platform_help], help_topic:"trust_score"}` → Help Card lookup → `sources` event with one `help` Source → Composer (fake) answer containing `[1]` → `done`. Introduce the closed `HelpTopicId` enum, `server/help/{en,bn}/*.md` (start with 3–5 cards), the `Source` builder and **CitationGuard** (strips unknown `[n]`).

## Why
Introduces Sources, `[n]` markers and the CitationGuard on the simplest domain (ADR-0002, ADR-0004).

## Acceptance criteria
- [ ] `sources` is emitted before the first `delta`.
- [ ] Composer output containing `[7]` with only one Source has `[7]` removed in the streamed text.
- [ ] The Composer prompt input contains `<source id=1 type=help>` and no URLs.
- [ ] Help Cards exist in both languages for every `HelpTopicId` used.

## Comments

### 2026-12-09: Implemented, closing

TDD through the agreed seam, `createChatApp(deps).request()`, with the fixture-replay Fake `LlmPort` (`tests/help.test.ts`, fixture `help_trust_score.json`).

1. RED → GREEN: "What is the Trust Score?" streams `status(planning)` → `status(searching:help)` → `sources` with one `help` Source (`id: trust_score`, `attribution: "Aparajeyo"`, `deep_link: null`) → `delta`s containing `[1]` → `done{answered}`.
2. RED → GREEN: the Composer's `[7]`, split across chunks (`" ["`, `"7] …"`), is removed with its leading space. No delta ends in a partial marker.
3. RED → GREEN: the Composer input (`ComposeInput.sourceBlocks`) holds `<source id=1 type=help>{"title":…,"text":…}</source>` in the Answer Language, with no URL, `/?` or `deep_link`.
4. RED → GREEN: one case per `HelpTopicIdSchema` value checks that both the English and Bangla cards exist and are used.

Files:
- `server/help/{en,bn}/*.md`: all 6 HelpTopicIds. The first line of each card is `# <title>`.
- `server/help/cards.ts` (`readHelpCard`) and `server/help/source.ts` (`retrieveHelp`).
- `server/grounding/citationGuard.ts`: the streaming strip, with a hold-back of trailing whitespace and an unclosed `[digits`.
- `server/grounding/sourceBlocks.ts`: renders the blocks. Only `content` is rendered, and `<` is escaped as `\u003c`.
- `llm/port.ts`: `Plan.help_topic` and `ComposeInput.sourceBlocks` are new. `llm/fake.ts` records `composeInputs`.
- `contract/schemas.ts`: exports the `ChatLang` and `HelpTopicId` types.

Verified: 14/14 tests pass, server `tsc` is clean and root ESLint is clean on the chatbot folder.

Notes:
- Help Sources use `deep_link: null`, because §5.2 has no help-to-lens format and no card targets a district yet.
- The `no_valid_citations` `replace` is not built yet. Help Answers are exempt from it anyway (ADR-0004). It lands with refusals and `replace` (slice 5, ticket 0007).
- The Time Bar card describes the cumulative day-to-time slider from commit `4830f01`. The Map owner should check the wording.
