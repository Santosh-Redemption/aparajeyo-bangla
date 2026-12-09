# Issue tracker: local markdown

Issues, PRDs, specs and tickets for the chatbot (`rag_chatbot`) feature are markdown files in this repo. There is no GitHub/Linear tracker for agent work here.

## Where they live

- All tickets: `src/features/chatbot/docs/agents/issues/`
- One file per issue: `NNNN-short-kebab-title.md` (zero-padded, next free number).
- PRDs/specs: same folder, prefixed `prd-` (e.g. `prd-0003-answer-citations.md`); child tickets link back to the PRD.
- Never write tickets anywhere else (not `.scratch/`, not the repo root).

## File format

```markdown
---
id: 0001
title: Short imperative title
labels: [needs-triage]
status: open        # open | closed
parent: prd-0003    # optional
blocked_by: []      # optional, list of ids
---

## What

## Why

## Acceptance criteria
- [ ] ...

## Comments
<!-- append dated notes here instead of a comment thread -->
```

## Operations

- **Create:** write a new file with the next free id.
- **Comment:** append a dated entry under `## Comments`.
- **Label / triage:** edit the `labels` list (see `triage-labels.md`).
- **Close:** set `status: closed` and add a closing comment; do not delete the file.
- **List / find:** grep the folder's frontmatter (e.g. `labels:.*ready-for-agent`, `status: open`).
