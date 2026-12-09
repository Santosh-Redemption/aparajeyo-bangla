---
id: 0009
title: "Slice 7: Official Alerts via AlertsPort, and Pinned Alerts on any district answer"
labels: [ready-for-agent]
status: open
parent: prd-0001
blocked_by: [0008]
---

## What
`AlertsPort` (in-memory fake) returning the active alerts list (shape from News contract v2.3 `AlertDetail` / list types, copied into `contract/`, not imported). `alerts_check` intent → filter by P-code, category and severity → alert Sources with `alert=<id>` deep links. For **any** Intent with a resolved district, active high/critical alerts for that district are added as `<pinned_alerts>` and cited. National alerts are included only for explicit national questions.

## Why
The most safety-critical data. It must surface even on food questions (ADR-0004).

## Acceptance criteria
- [x] A food question in a district with a high-severity alert yields an Answer citing that alert.
- [x] Low or expired alerts are not pinned.
- [x] The alerts list is cached for 60 s (in-memory in this slice; Valkey in 0012).

## Comments

- 2026-12-10 (implementation): `server/alerts/` (port with the v2.3 `AlertDetail`/`AlertListResponse` types re-declared next to the port, as `food/port.ts` does, rather than in `contract/`, which holds only the client-safe zod schemas; in-memory fake; 60 s cache; Sources). Rules as built: "active" = `is_active` and `expires_at` unset or ahead of the clock; Pinned Alerts are listed after the answer's own Sources (contract mock `chat_stream_answered.json`), most severe then newest, at most 5, and rendered for the Composer inside `<pinned_alerts>`. `alerts_check` with a district returns only alerts covering it (no National ones); with no district (national question) it returns every active alert. A `no_results`/`stale_data` Refusal after Retrieval still sends the Pinned Alerts in `sources` and cites them in the template. Ports now run in parallel (`Promise.all`). Open: an AlertsPort failure currently fails the turn; decide on degrade-vs-fail when the real adapter lands (0014).
