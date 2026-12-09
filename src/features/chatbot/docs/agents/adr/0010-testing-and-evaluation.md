# ADR-0010: Testing seams, CI and evaluation within 3.4 GiB RAM

- **Status:** Accepted (2026-12-09)

## Decision
- **TDD vertical slices** (one failing behavioural test → minimal code). Only external LLM/embedding APIs and raw network faults are mocked. Postgres and Valkey run as **real containers**.
- **Server:** `vitest` + `testcontainers` with `postgres:17-alpine` and `valkey/valkey:8.1-alpine` (~300 MB RAM together), mirroring `food/api`.
- **UI:** `bun test` + `happy-dom`, run from the chatbot's own package script. Root `tests/unit` is outside the write boundary.
- **LLM in CI:** fixture replay through a Fake `LlmPort`. Food/News/Alerts use in-memory fakes, plus contract tests of the HTTP adapters against the Docs-repo mocks.
- **CI:** `.github/workflows/chatbot.yml` (the one granted root-level file). It runs typecheck, lint, server container tests, UI tests, and a compliance grep (no Google Maps/Places, no YouTube `search.list`, no committed secrets/gitleaks). **No live LLM calls on PRs.**
- **Golden set:** `src/features/chatbot/eval/golden.jsonl`, ~90 items (30 bn / 30 en / 30 Banglish) across Food, News, Alerts, help, refusals, ambiguity and injection. Each item has the expected intents, P-codes, Answer Language, refusal/clarify expectation and allowed Source types.
- **Live eval:** `bun run eval:live`, manual or nightly only, against real providers and services. It measures:
  - routing accuracy and P-code exact match;
  - citation validity (rule-based);
  - groundedness (Groq LLM judge plus owner spot checks).
- **Gates:** 100% citation validity, ≥90% routing accuracy, 100% correct refusals on no-data items.
- **Harness:** a custom Bun script (no Promptfoo), reusing the same Ports and fakes.

## Consequences
- PR CI is deterministic, free and fits local WSL (3.4 GiB).
- Live quality regressions are caught only by the nightly or manual eval.
