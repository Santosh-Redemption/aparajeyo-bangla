# ADR-0006: Answer-language policy and minimal, chatbot-only normalization

- **Status:** Accepted (2026-12-09)

## Decision
- **Answer Language** is decided in code:
  - the Question contains Bengali script → `bn`;
  - else the Planner says `is_banglish` → the Map UI `lang` (default `bn` if unknown);
  - else → `en`.
- The Planner always emits both `query_en` and `query_bn` for retrieval, whatever the Answer Language.
- Sources are passed to the Composer in the Answer Language only (`*_en` or `*_bn` fields).
- **Lookup Normalization** is deliberately minimal: Unicode NFC, whitespace collapsing, case folding, and Bangla→ASCII digit mapping, used **only for Gazetteer lookup**. It is **not** a TypeScript port of `csebuetnlp/normalizer`. The Food track forbids that port, and retrieval normalization belongs to the owning services (Food, Product A).
- This normalization lives only in `src/features/chatbot/server/` and must never be imported by or moved into `src/features/food/`.

## Consequences
- Banglish answers follow the user's stated UI preference, not unreliable free-tier Banglish generation.
- Rare Unicode variants (e.g. `য়` as decomposed `য + ়`) are covered by NFC. Anything beyond that is handled by Gazetteer aliases, not new normalization rules.
