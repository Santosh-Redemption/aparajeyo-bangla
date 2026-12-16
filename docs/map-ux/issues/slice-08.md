# Slice 08: Tablet layout

**Goal:** at 768px, filters and banners share the space beside the panel instead of pushing it down. Fixes P2-6.

**Depends on:** Slices 01 and 07. **Decision:** PRD 5.

## Files allowed

- `src/components/hud/MapHudV2.tsx`
- `e2e/map-ux.spec.ts`

## Work

1. Measure the first top-bar row separately from the filter rows.
2. At 768–1023px, start the right panel and drawers under the first row (`--panel-top-offset`). Keep a separate variable for the banner column, which starts below the filters.
3. While a panel or drawer is open, limit filter rows and banners to the width beside it.
4. Check every user of `--panel-top-offset`: `MapPanel`, the three drawers and the event stepper.

## Protected invariants checked

- Panel widths (360px and 400px), `--panel-inset-right` and map padding.
- Mobile and desktop positions do not move.

## Skill

`impeccable` `polish`, then Playwright MCP for visual QA.

## Verification gate

- G1–G7.
- New e2e test at `768×1024` with food lens, district panel, status line and alert banner: no overlap, and the panel top is within 8px of its position without filters.
- The same check with a news drawer open.
- "More" popovers open fully on screen.

**`e2e/` assertions expected to change:** none.
