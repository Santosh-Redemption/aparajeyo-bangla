---
id: prd-0001
title: Platform-wide bilingual assistant (v1)
labels: [ready-for-human]
status: open
---

## What
A bilingual (Bangla/English, Banglish-tolerant) chat panel inside the Map that answers questions about **Food**, **News**, **Official Alerts** and **platform help** across all 64 districts, 495 upazilas and 12 city corporations. Every factual claim cites a numbered Source that deep-links into the Map. Travel and Weather get a templated "coming soon" reply.

## Why
Information is scattered across overlays. A grounded assistant lets residents and travellers ask "any good kacchi in Sylhet, and is the road there safe today?" and land on the right pins, stories and alerts.

## Architecture (agreed 2026-12-09)
See `../CONTEXT.md` and ADR-0001 … ADR-0010.
- Hono/Bun Chat Service on Render US. ChatPanel mounted in the Map by its owner.
- Two LLM calls per Question: Planner (JSON) → deterministic Resolver + parallel Retrieval → tool-less Composer → CitationGuard.
- Live retrieval through Ports: Food v0.5 search (proposed), News v2.4 search (proposed), the existing Alerts list, and checked-in Help Cards. **No vectors in v1.**
- Deterministic HDX COD-AB v03 Gazetteer. Answer Language decided in code.
- Gemini `gemini-3.5-flash-lite` → Groq fallback. $0 budget with rate limits plus a Daily LLM Ledger.
- Stateless server, anonymized metrics only, SSE over fetch (`status`, `sources`, `delta`, `replace`, `done`, `error`).

## Slice plan (in order)
| # | Ticket | Slice |
|---|---|---|
| — | 0001 | Build-isolation check (before slice 1) |
| — | 0002 | Contract proposals (before slice 3) |
| 1 | 0003 | Tracer bullet: `POST /chat` + `/health` |
| 2 | 0004 | Help question with cited Help Card |
| 3 | 0005 | Food answer via Gazetteer + FoodSearchPort |
| 4 | 0006 | ChatPanel UI |
| 5 | 0007 | Refusals + `replace` |
| 6 | 0008 | Ambiguous place → Clarification |
| 7 | 0009 | Alerts + Pinned Alerts |
| 8 | 0010 | News via NewsSearchPort |
| 9 | 0011 | Language policy |
| 10 | 0012 | Rate limits + Daily LLM Ledger |
| 11 | 0013 | Gemini → Groq fallback + timeouts |
| 12 | 0014 | Real HTTP adapters, eval harness, Docker/Render |

Human tasks: 0015 – 0019. CI workflow: part of 0003 (created) and extended by later slices.

## Success criteria
- Golden set (~90 items, 30 bn / 30 en / 30 Banglish): 100% citation validity, ≥90% routing accuracy, 100% correct refusals on no-data items.
- Zero raw Questions stored, zero Google Places data, zero YouTube `search.list`, zero committed secrets.

## Comments
