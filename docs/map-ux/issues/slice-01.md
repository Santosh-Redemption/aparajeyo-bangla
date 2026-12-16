# Slice 01: Top banner column

**Goal:** the critical alert is never covered, and banner headlines can be read at 360px. Fixes P0-1, P1-2 and the national part of P1-5.

**Depends on:** Slice 00. **Decisions:** PRD 1–4, 20, 22. [ADR 0001](../adr/0001-measured-hud-stacks.md).

## Files allowed

- `src/components/hud/MapHudV2.tsx`
- `src/components/hud/NationalNewsBanner.tsx`
- `src/components/hud/CriticalAlertBanner.tsx`
- `src/components/hud/DevelopingEventBanner.tsx`
- `src/components/map/DevelopingEventStepper.tsx`
- `e2e/map-ux.spec.ts`

## Work

1. Render `NationalNewsBanner` inside the existing banner column, after the alert and event banners. Remove its fixed offsets and its right-drawer offset logic.
2. Below 768px, show national news as a 44px pill with a localized count. It opens the existing list.
3. Below 768px, make alert and event headlines two-line tap targets. Move `critical-alert-view` and `developing-event-track` onto them. The action stays the same.
4. Make dismiss and "others" buttons a true 44px on mobile.
5. On mobile, render the event stepper in the column instead of at the banners' own top offset.
6. Publish the column's bottom edge as a CSS variable for later slices.
7. Keep the open national list above the time bar, or limit its height, so it is usable at `360×640`.
8. Format all digits and the date in the national list with the existing helpers.
9. Add `data-hud-zone` to the national banner and stepper.

Leave the 6-second rotation alone. Slice 10 removes it.

## Protected invariants checked

- `role="status"` and the polite, announce-once behaviour of the critical banner.
- Dismissal stays per alert, per tab session.
- Banners stay below drawers and the top bar.
- No `uppercase` or letter-spacing on Bangla text.

## Skill

`impeccable` `polish`, then Playwright MCP for visual QA.

## Verification gate

- G1–G7.
- New e2e test: with alert, event and national news all present, there is no overlap at all four sizes plus `360×640`.
- The same test with the event stepper open on mobile.
- The full alert headline is visible at 360px in Bangla. Titles longer than two lines end in an ellipsis.

**`e2e/` assertions expected to change:** none. `critical-alert-view` and `developing-event-track` must still work unedited.
