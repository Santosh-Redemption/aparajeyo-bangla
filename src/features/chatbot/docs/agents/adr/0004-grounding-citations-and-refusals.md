# ADR-0004: Server-built Sources, CitationGuard, templated Refusals, `replace` event

- **Status:** Accepted (2026-12-09)

## Decision
- Retrieval produces numbered **Sources** with server-built Deep Links in the URL format that `src/lib/mapUrlState.ts` parses (`place`, `story`, `alert`, `d`, `lens` params). The format is re-implemented inside the chatbot and never imported. **The LLM never sees or writes URLs.**
- The SSE `sources` event is sent **before** any `delta`, so the UI can render source chips while the answer text streams.
- **CitationGuard** (after the Composer, with a short stream hold-back buffer):
  - it removes any `[n]` that doesn't match a Source;
  - if a factual (non-smalltalk, non-help) Answer ends with zero valid citations, it emits **`replace {text, reason: "no_valid_citations"}`** with the Refusal template.
- **Templated Refusals (no LLM call):** `no_results`, `unsupported_domain` (Travel/Weather: the Map has it; one `help` Source links to that view), `stale_data` (News outside the requested range; Food's `dataset_version` shown), `out_of_scope`.
- **Attribution:** whenever a Food Source is cited, the footer shows the Food API's `attribution_text` (OSM/ODbL, Overture). News Sources always name the outlet, and the Trust Score is shown.
- **Pinned Alerts:** active `extreme`/`severe` Official Alerts for the resolved district are always included and cited, whatever the Intent.

## Consequences
- A non-trivial share of free-tier answers may be refused instead of ungrounded. The golden set gates require 100% citation validity.
- A deep-link format change in the Map silently breaks chatbot links. A contract test pins the URL format, and the Map owner is told about the dependency.
