---
id: 0019
title: Map UI owner mounts ChatPanel and wires navigate()
labels: [ready-for-human]
status: open
parent: prd-0001
blocked_by: [0006]
---

## What
The Map UI owner adds the one-line `<ChatPanel …/>` mount (snippet to be added here by slice 4) to the Map HUD, passing `lang`, `selectedDistrictPcode`, `lens` and a `navigate(url)` callback that applies the deep link through the existing URL-state machinery.

## Why
The chatbot may not edit `src/components/**` or `src/store/**` (write boundary, ADR-0003).

## Acceptance criteria
- [ ] The panel opens from the HUD on desktop and mobile; source chips navigate to the right pin, story or alert.

## Comments

### 2026-12-09: Mount snippet (from slice 4, ticket 0006)

```tsx
import { ChatPanel } from "@/features/chatbot";

<ChatPanel lang={lang} selectedDistrictPcode={selectedDistrictPcode} lens={lens} navigate={(url) => router.push(url)} onClose={closeChat} />
```

- `navigate(url)` receives a **relative** Map URL (`/?lens=food&place=…`, `/?lens=news&story=…&date=…&time=…[&d=…]`, `/?alert=…`, `/?d=…[&s=…]`). Apply it through the existing URL-state machinery (`router.push` if the Map re-parses on navigation; otherwise parse it with `parseV2UrlState` and apply it to the store).
- `selectedDistrictPcode` is an `ADM2_PCODE` (`BD####`) or `null`, not a slug.
- The panel fills its container (`h-full w-full`): the HUD owns its size and position, and when it is shown. Mount it only while it is open, because mounting is what sends the `/health` warm-up.
- Needs `NEXT_PUBLIC_CHAT_API_BASE_URL`, or pass `apiBaseUrl`.

