# ADR-0001: Fixed two-call Planner → Retrieval → Composer pipeline

- **Status:** Accepted (2026-12-09)
- **Deciders:** chatbot owner (grilling session, Rounds 2–3)

## Context
The assistant spans Food, News, Official Alerts and help. It runs on free-tier LLM quotas (ADR-0007) with Gemini primary and Groq fallback, and it reads untrusted text (news headlines, POI names). A native multi-round tool-calling agent has unpredictable call counts, provider-specific tool-calling quirks, and gives injected content a path to trigger tool calls.

## Decision
Every Question costs **at most two LLM calls**:
1. **Planner**: structured JSON (zod `Plan` schema). Input: Question, History (≤6 turns), Map Context. **Never sees retrieved content.**
2. **Resolver + Retrieval**: deterministic TypeScript. It resolves P-codes, Answer Language, BST date range (≤30 days) and Default Scope, then calls Ports in parallel.
3. **Composer**: plain-text answer with `[n]` markers from numbered `<source>` blocks and `<pinned_alerts>`. **No tools, no URLs.** ~150 words (en) / ~120 words (bn).

Templated Refusals and Clarifications skip the Composer. Smalltalk and help skip the data Ports.

## Consequences
- Cost per Question is predictable. Gemini and Groq stay interchangeable, since both just return JSON or text.
- Each stage is a test seam: Plan fixtures → Resolver/Retrieval with fakes → Composer fixtures → CitationGuard.
- It can't follow up with a second retrieval round ("now show only ones with video"). Follow-ups rely on History, and the Planner re-plans each turn.
- Multi-domain questions are capped at 2 intents per turn.
