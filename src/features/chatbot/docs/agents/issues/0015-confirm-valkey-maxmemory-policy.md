---
id: 0015
title: Confirm the shared Render Key Value maxmemory-policy
labels: [ready-for-human]
status: open
parent: prd-0001
blocked_by: []
---

## What
In the Render dashboard, confirm the shared Free Key Value instance's `maxmemory-policy` is `volatile-lru` or `allkeys-lru` (not `noeviction`). Record the value here.

## Why
The chatbot shares the 25 MB instance with Food (ADR-0003). `noeviction` would make writes fail once memory is full.

## Acceptance criteria
- [ ] Policy recorded in a comment; ADR-0003 updated if it changes the design.

## Comments
