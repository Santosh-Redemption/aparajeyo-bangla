# Domain docs: single context

The chatbot feature is one bounded context. Its domain docs live here, not at the repo root:

- **Glossary / ubiquitous language:** `src/features/chatbot/docs/agents/CONTEXT.md`
- **Architecture decision records:** `src/features/chatbot/docs/agents/adr/NNNN-short-title.md`

Create `CONTEXT.md` and ADRs lazily, the first time there is a term or decision worth recording. Read `CONTEXT.md` before naming things in code, tests, or tickets, and use its terms.

Do not create a repo-root `CONTEXT.md`, `CONTEXT-MAP.md`, or `docs/adr/`.
