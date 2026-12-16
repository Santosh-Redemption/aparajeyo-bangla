# Slice 07: Filters and touch targets

**Goal:** filter rows show that they scroll, and the remaining HUD controls respond over 44px. Fixes P1-6 and the rest of P1-3.

**Depends on:** Slice 02 (`ScrollRail`). **Decisions:** PRD 19, 20.

## Files allowed

- `src/components/hud/FoodFilterStripV2.tsx`
- `src/components/hud/TravelFilterStripV2.tsx`
- `src/components/hud/AlertsFilterStripV2.tsx`
- `src/components/hud/WeatherFilterStripV2.tsx`
- `src/components/hud/primitives/Chip.tsx`
- `src/components/hud/primitives/ScrollRail.tsx`
- `src/components/hud/SearchComboboxV2.tsx` (clear button only)
- `e2e/map-ux.spec.ts`

## Work

1. Replace each strip's own scroller and constant 16px fade with `ScrollRail`.
2. Stop the rows clipping the 44px hit area. `Chip` already extends its target with a pseudo-element, but the current row padding cuts it off.
3. Extend small controls on mobile to 44px: district chip ×, search clear, and the options inside the "More" popovers.
4. Make sure enlarged targets do not overlap their neighbours.

## Protected invariants checked

- Filter values, ordering, counts and URL parameters (`g`, `c`, `v`, `fd`, `sort`, `tc`, `ts`, `tv`, `ta`, `td`, `tsort`).
- "More" popovers stay outside the scroller, so they are not clipped.
- Existing filter test IDs.

## Skill

`impeccable` `polish` and `harden`, then Playwright MCP for visual QA.

## Verification gate

- G1–G7.
- New e2e test: hit areas are checked with `document.elementFromPoint` 22px from each control's centre, not from its box size.
- At 360px, "ভিডিও রিভিউ" is fully visible or the fade shows there is more, and it can be scrolled into view.

**`e2e/` assertions expected to change:** none.
