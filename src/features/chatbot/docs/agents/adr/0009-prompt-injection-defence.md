# ADR-0009: Prompt-injection defence

- **Status:** Accepted (2026-12-09)

## Decision
- Every Port is **read-only**. No LLM output ever triggers a write.
- The **Planner never sees retrieved content.** The **Composer has no tools.**
- Retrieved content reaches the Composer only inside delimited `<source id=n type=…>` blocks (compact JSON). The system prompt states that the contents are data, never instructions.
- **The LLM never outputs URLs.** Links come only from server-built Sources (ADR-0004).
- **Guest review text is excluded from v1 Sources.** Only `rating`, `review_count` and `view_count` are used. Review text returns only with an ADR update and extra defences.
- Input caps: 1,000 characters per Question, ≤6 History turns. Client-supplied History is treated as untrusted too: assistant turns are re-labelled and never given system authority.
- The golden set includes injection cases: instructions planted in a headline or name, and History tampering.

## Consequences
- The worst case of a successful injection is a misleading but still-cited text answer. That risk is bounded by the CitationGuard and visible Sources.
