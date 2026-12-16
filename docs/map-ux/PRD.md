# Map UX polish: PRD

Status: locked 2026-12-17. Changes need the owner's approval.

Read first: [CLAUDE_RULES.md](CLAUDE_RULES.md) (binding), then [CONTEXT.md](CONTEXT.md) (component inventory). Finding IDs such as P0-1 come from the baseline audit, kept outside the repo at `C:\dev\CloudCamp\map-ux-audit\baseline\REPORT.md`.

## Problem

The map HUD is a set of independently positioned layers that do not know about each other. On a 360px phone the national news banner covers the critical alert, district tabs read "আ…", "স…", "খ…", the peek sheet shows no usable content, and the news time bar spills off its card.

## Goal

Every HUD layer is readable, reachable and free of overlap, in Bangla and English, light and dark, on phone, tablet and desktop. The work is cosmetic and ergonomic only. Data, URL state, the store, map layers, chatbot and food community logic do not change.

## Decisions

### Top of the screen

1. **One banner column at every width**, measured from the top bar, in this order: critical alert, developing event, national news. The national banner loses its fixed `top-[68px]` / `top-[122px]` offsets. See [ADR 0001](adr/0001-measured-hud-stacks.md).
2. Below 768px, national news is a compact pill ("২০ জাতীয় খবর") that opens the existing list.
3. Below 768px, alert and event headlines wrap to two lines and are themselves the tap target, replacing the separate "দেখুন" button. The existing `data-testid` moves to the headline. Dismiss and "+১৯" stay as separate 44px buttons.
4. On mobile, the developing-event stepper joins this column.
5. At 768–1023px, the right panel starts under the first top-bar row. Filter rows and banners are limited to the space beside it.

### Bottom of the screen

6. **One measured bottom stack.** Mobile order from the bottom: dock, time bar, then legend or hint. See [ADR 0001](adr/0001-measured-hud-stacks.md).
7. **Dock labels.** Icon beside label when there is room; icon over a 12px label when the dock has under about 560px, decided by a container query; icon only below 500px viewport height. See [ADR 0002](adr/0002-labelled-dock-over-canvas-coverage.md).
8. **Time bar on mobile:** two rows of 44px controls, 96–112px tall in total. Row 1: live count, date, icon-only category button. Row 2: reset, slider, readout. The weather bar uses the same layout. Desktop keeps one row, 8px above the dock.
9. **Short screens:** the map controls use the existing `hideZoom` prop only when the measured gap between the top column and bottom stack cannot fit them. Taller phones keep the zoom buttons.

### Companion and chat

10. The tiger launcher sits at the right edge, above the dock line at every width. On mobile it sits above the sheet at peek and is hidden at half and full. Its hit area is 44px.
11. The launcher is hidden while chat is open.
12. Desktop chat is lifted above the dock and any time bar, with its height reduced to fit. On very short windows it may cover the time bar. `z-[35]` and the `--panel-inset-right` offset do not change.
13. Opening chat moves focus to the chat wrapper (`tabIndex={-1}`, `focus:outline-none`), not the text box, so the mobile keyboard stays closed. Closing returns focus to the launcher, or to search if the launcher is hidden. If a chat link opened a panel, the panel keeps focus.
14. On mobile, the chat wrapper gets an opaque background (`#FFFDF9` light, `#120D09` dark) and passes `!backdrop-blur-none` through the existing `className` prop.

### District panel

15. **Tabs** are one horizontally scrollable row of labelled tabs, 13–14px text, 44px tall. The active tab scrolls into view. Overview gains a visible label. Arrow, Home and End keys work.
16. **Header:** both names on one title line. Summary chips become one scrolling row at every size.
17. **Peek** stays at 30dvh and shows handle, title, chips and tabs, with no body. If there is not enough height, chips drop first, then tabs.
18. Tapping a chip or tab at peek also calls the existing `setPanelDetent('half')`. This is an approved interaction change. It needs no store edit and fires the existing `sheet_detent_changed` event.

### Shared rules

19. **`ScrollRail`** is one shared component for tabs, chips and filter strips. It shows a 24px fade only on sides with hidden content.
20. **Touch:** controls respond over at least 44×44px. Chips may stay 36px visually if the row does not clip their hit area. Banner and close buttons are a true 44px.
21. **Text:** 12px is allowed only for icon-over-label dock items. Other HUD text we touch aims for 14px; district tabs may use 13px.
22. **Dates and numerals:** digits go through `formatNumber`. A localized label ("১৭ ডিসেম্বর", "17 Dec") covers the native date input, which still opens the picker. "LIVE" becomes "লাইভ" in Bangla. Stored and URL values do not change. The opened picker keeps the browser's language.
23. **Blur:** none on panels, sheets, drawers or full-screen backdrops, which become near-opaque. Small HUD pieces keep 12px.
24. **Drawers:** news, alert and event drawers share one visual shell but stay outside `MapPanel`. News and alert use `78dvh` on mobile, event stays `68dvh`. They have no drag handle, because they do not drag. See [ADR 0004](adr/0004-drawers-share-shell-not-mappanel.md).
25. **Viewport:** `viewport-fit=cover` is exported from `src/app/page.tsx`, so only `/` changes. `vh` becomes `dvh` in the loading screen, ranked lists and drawers.
26. **Motion:** the sheet follows the finger 1:1 and settles in 200ms with unchanged snap thresholds. `transition-all` is replaced by named properties. The pulsing live dot and the 6-second headline rotation are removed. `prefers-reduced-motion` is respected throughout.
27. The detail panel docks on the right. See [ADR 0003](adr/0003-detail-panel-docks-right.md).

## Out of scope

See [TEAMMATE_NOTE.md](TEAMMATE_NOTE.md).

## Measurable gates

### Common gate (every slice)

| ID | Check |
| --- | --- |
| G1 | `bunx eslint --max-warnings=0 <touched files>` passes, and `bunx tsc --noEmit` shows no new errors |
| G2 | `bun run test:unit` passes |
| G3 | `bun run test:e2e` shows no failures beyond the Slice 0 baseline, except assertion changes named in the ticket |
| G4 | Playwright MCP before and after screenshots at `360×800`, `390×844`, `768×1024` and `1440×900`, in Bangla and English, light and dark |
| G5 | Layout check at `360×640`: nothing overlaps or is cut off |
| G6 | Zero console errors during the scripted checks |
| G7 | The diff touches only files the ticket allows, no off-limits path, and adds no binary |

Screenshots go to `C:\dev\CloudCamp\map-ux-audit\slice-NN\`. Never hardcode that path in committed code: the e2e suite reads `MAP_QA_OUT_DIR` and falls back to the git-ignored `test-results/`.

### Outcome targets

| Measure | Target |
| --- | --- |
| Overlap between visible HUD zones | 0 in the test matrix. Chat may cover the time bar on very short windows |
| Clipped district tab or dock labels | 0 |
| Horizontal overflow inside the time bar and Food tab at 360px | 0 |
| Hit area of controls we own, on mobile | at least 44×44px |
| Clear canvas on first load | at least 90% at `1440×900`. At `390×844`: 85%, lowered to 80% only if the Slice 5 measurement requires it |
| Web font preloads on `/` | 2, unchanged |

iOS safe-area behaviour cannot be confirmed without a device. Until someone tests on an iPhone, mark it **not verified on iOS**.

## Skill roles

| Skill | Use |
| --- | --- |
| `impeccable` (`polish`, `harden`) | Visual slices 1–9 and the Slice 11 review |
| `emilkowalski/skills` (`gestures`, `interrupt-ui`, `animate`) | Slice 10 motion, and any sheet or drawer transition |
| `design-taste-frontend` | Optional spacing and hierarchy check only |
| Playwright MCP | Visual check before any slice is marked complete |

## Delivery

Twelve slices in order, in [issues/](issues/). Each is one local commit on `main` after its gate passes. **Never push. Stop after each slice and wait for review.** Never run two slices in one turn.

| Slice | Title | Findings |
| --- | --- | --- |
| [00](issues/slice-00.md) | Test baseline | none |
| [01](issues/slice-01.md) | Top banner column | P0-1, P1-2, national part of P1-5 |
| [02](issues/slice-02.md) | District tabs and peek | P0-2, P0-3 |
| [03](issues/slice-03.md) | Bottom stack and companion | P1-1 |
| [04](issues/slice-04.md) | Time bar | P0-4, P1-5, P1-7, P2-4 |
| [05](issues/slice-05.md) | Dock labels | P1-4 |
| [06](issues/slice-06.md) | Chat placement and focus | P2-2, P2-3, chat part of P2-1 |
| [07](issues/slice-07.md) | Filters and touch targets | P1-3, P1-6 |
| [08](issues/slice-08.md) | Tablet layout | P2-6 |
| [09](issues/slice-09.md) | Drawers, blur and viewport | P2-1, CONTEXT.md items 1–4 |
| [10](issues/slice-10.md) | Motion | decision 26 |
| [11](issues/slice-11.md) | Close-out | none |
