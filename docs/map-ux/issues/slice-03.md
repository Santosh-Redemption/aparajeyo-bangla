# Slice 03: Bottom stack and companion

**Goal:** the legend, hint, time bar and tiger launcher never overlap each other or the map controls. Fixes P1-1.

**Depends on:** Slice 01. **Decisions:** PRD 6, 10, 20. [ADR 0001](../adr/0001-measured-hud-stacks.md).

## Files allowed

- `src/components/hud/MapHudV2.tsx`
- `src/components/companion/CompanionDock.tsx`
- `src/components/map/BstTimeBar.tsx` (position only)
- `src/components/map/DevelopingEventStepper.tsx` (desktop position only)
- `src/components/hud/FirstRunHint.tsx`
- `e2e/map-ux.spec.ts`

## Work

1. Measure the dock and time bar and publish the stack height as CSS variables on the HUD root.
2. Position the legend, hint, time bar and desktop event stepper from those variables instead of fixed pixel offsets. On mobile, the order from the bottom is dock, time bar, then legend or hint.
3. Place the launcher at the right edge, above the dock line, at every width. Give it a 44px hit area.
4. With a mobile sheet open: launcher above the sheet at peek, hidden at half and full.
5. Keep the time bar's reserved right column. At 360px the bar ends at x=290 and the launcher starts at x=304, a 14px gap.
6. Make the hint's dismiss button respond at 44px.
7. Add `data-hud-zone` to the companion, the time bar card and the desktop stepper.

## Protected invariants checked

- The launcher keeps its `chat-launcher` test ID, label and `z-[35]`.
- `--panel-inset-right` and `--sheet-inset-bottom` keep their meaning and values.
- The dock still hides on mobile while a panel or drawer is open.
- The map canvas is never remounted.

## Skill

`impeccable` `polish`, then Playwright MCP for visual QA.

## Verification gate

- G1–G7.
- New e2e test: no overlap between launcher, map controls, time bar, legend, hint and dock, in plain, food, news and weather states, with the panel closed and at peek.
- Launcher is absent at half and full, and returns at peek.
- The map attribution stays readable.

**`e2e/` assertions expected to change:** none. The existing overlap tests now also see the new zones and must pass.
