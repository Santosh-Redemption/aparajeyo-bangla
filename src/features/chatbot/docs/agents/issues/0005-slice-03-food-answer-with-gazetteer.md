---
id: 0005
title: "Slice 3: Food question resolved via Gazetteer and FoodSearchPort, with ODbL attribution"
labels: [ready-for-agent]
status: closed
parent: prd-0001
blocked_by: [0004, 0002]
---

## What
"Kacchi in Sylhet" → Plan `{intents:[food_find], places:[{text:"Sylhet"}], food:{cuisines:["biryani_kacchi"], …}}` → Gazetteer resolves ADM2 P-code `BD6091` → `FoodSearchPort` (in-memory fake) → top-N food Sources with deep links (`lens=food&place=<id>`) and `attribution_text` → cited Answer.
- Build `server/gazetteer/` (a build script reading `contracts/news_map/geo_codes.json` from the Docs repo → checked-in `gazetteer.json` with curated aliases, and `resolve.ts`), plus Lookup Normalization (ADR-0005, ADR-0006).
- The Map Context `selected_district_pcode` is used as the Default Scope when no place is named.

## Why
First real domain. Establishes the Resolver, the Gazetteer and the Deep Link format.

## Acceptance criteria
- [x] "Sylhet", "সিলেট", "shylet" and "sylhet" all resolve to the same ADM2 P-code; legacy spellings (Chittagong, Comilla, Jessore, Barisal, Bogra) resolve correctly.
- [x] Division names that equal district names (all 8: Dhaka, Sylhet, Chattogram, …) resolve to the **district** ADM2 P-code by default, not to the division; a separate division ID (e.g. `BD60`) is not a P-code target in v1.
- [x] With no place in the Question, the Map's selected district is used; an explicit place overrides it.
- [x] Food Sources carry `attribution_text`, and the `done`/`sources` payload exposes it for the footer.
- [x] Deep links match the format parsed by `src/lib/mapUrlState.ts` (contract test with literal expected URLs).
- [x] Review text is never present in Sources (ADR-0009).
- [x] The gazetteer build never reads `src/features/food/data/`.

## Comments

### 2026-12-09: Implemented, closing

TDD through `createChatApp(deps).request()`, with the fixture-replay Fake `LlmPort` (`food_kacchi_sylhet.json`) and the in-memory `FoodSearchPort` (`food/fake.ts`, catalogue = the contract mock `food_search.json`). `ChatAppDeps.food` is now required.

1. RED → GREEN: "Kacchi in Sylhet" → `status(searching:food)` → the Port receives `district_id: BD6091, cuisine: [biryani_kacchi]` → two food Sources (exact object, incl. `deep_link`, `attribution`, `dataset_version`) → `done{answered}`.
2. RED → GREEN: spellings and legacy names (Sylhet/sylhet/সিলেট/shylet, Chittagong, Comilla, Jessore, Barisal, Bogra, …). "shylet" was red until bounded fuzzy matching was added.
3. Guard (green on first run, since `build.ts` leaves divisions out): the 8 division names, in English and Bangla, resolve to the district.
4. RED → GREEN: Default Scope. No place → `selected_district_pcode`; an explicit place overrides it; an unknown place falls back to it.
5. Guards (green on first run; each was mutation-checked by breaking the code and watching it fail): Locality Aliases scope to the city corporation (`upazila_id`) as well as the district; literal `/?lens=food&place={id}` Deep Links; `attribution_text` on every Food Source; a missing name in one language falls back to the other; review fields on the Port's items never reach Sources or `<source type=food>` blocks; a Bangla Question gives the Composer Bangla names; `gazetteer.test.ts` checks the build input, the 64/507 counts, that there are no division P-codes, and that every alias names a known P-code.

Files:
- `server/gazetteer/`: `normalize.ts` (Lookup Normalization: NFC, whitespace, case, Bangla digits), `aliases.ts` (curated legacy, romanized and locality aliases), `build.ts` (`bun run gazetteer:build <Docs>/contracts/news_map/geo_codes.json`; refuses any other input), `gazetteer.json` (64 districts, 507 ADM3, 43 aliases, one entry per line), `resolve.ts` (exact lookup, then optimal-string-alignment fuzzy matching with a budget of 0/1/2 edits for keys of under 4, 4–5 and 6+ characters; ties are `ambiguous`).
- `server/resolver.ts` (`resolveScope`), `server/food/{port,fake,source}.ts`, `server/grounding/deepLinks.ts`.
- `llm/port.ts`: `Plan.places` and `Plan.food` are new. `server.ts`: `CHAT_FOOD_FIXTURE` optionally loads a catalogue for local runs.

Verified: 47/47 tests pass, server `tsc` is clean and root ESLint is clean on the chatbot folder.

Notes:
- Food Sources and Composer content use `rating` and `view_count` only. `review_count` is not in Food v0.4/v0.5 `FoodPinProperties`/`FoodSearchItem`, so it isn't sent. If the Food owner wants it, it belongs in ticket 0016.
- The attribution footer reads it from the `sources` event (`Source.attribution`). `DoneEventDataSchema` is strict and has no attribution field, so `done` is unchanged.
- Retrieval sends `cuisine`/`category` when the Plan has them, and otherwise `q = query_en`. The limit is 5 (`FOOD_SOURCE_LIMIT`).
- An **ambiguous** mention (e.g. "Kaliganj", "Sherpur") currently falls through to the Default Scope. Clarification is slice 6 (0008); `resolvePlace` already returns the candidates.
- Not done yet: the `no_results` Refusal on an empty Food response (slice 5, 0007).
