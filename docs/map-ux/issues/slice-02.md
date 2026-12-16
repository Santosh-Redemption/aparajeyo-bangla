# Slice 02: District tabs and peek

**Goal:** all district tab labels are readable, and the peek sheet is useful. Fixes P0-2 and P0-3.

**Depends on:** Slice 00. **Decisions:** PRD 15–21.

## Files allowed

- `src/components/hud/primitives/ScrollRail.tsx` (new)
- `src/components/hud/primitives/index.ts`
- `src/components/drawer/DistrictPanelV2.tsx`
- `e2e/map-ux.spec.ts`

## Work

1. Build `ScrollRail`: one horizontal row with a 24px edge fade only on sides with hidden content. It must not clip the 44px hit area or the focus ring of its children.
2. Use it for the tabs: icon plus full label, 13–14px, 44px tall, including Overview. Scroll the active tab into view inside the rail only, never the page. Skip smooth scrolling under reduced motion.
3. Add arrow, Home and End keys to the tab list, with a single tab stop.
4. Use it for the summary chips, in one row. Chips respond over 44px.
5. Put both district names on one title line. Keep the division line at half and full.
6. At peek, show title, chips and tabs, with no body. When height is short, drop chips first, then tabs.
7. At peek, a chip or tab tap changes the section and calls the existing `setPanelDetent('half')`.

`panel.minimized` (title row only) is a separate, existing state and keeps working.

## Protected invariants checked

- **`<DistrictFoodCommunity>` contract:** same props and `key`, one scroll container, no horizontal overflow at 360–400px.
- Peek stays 30dvh. `mapSheet` and `mapPadding` tests pass unedited.
- No change to the store or the URL. `s=` still follows the section.
- Existing `district-tab-*` and `district-summary-*` test IDs.

## Skill

`impeccable` `polish` and `harden`, then Playwright MCP for visual QA.

## Verification gate

- G1–G7.
- New e2e test: no tab label is truncated, and every tab can be reached by scrolling and by keyboard, in both languages.
- New e2e test: at peek, title and tabs are fully visible at `360×800`; tapping a tab opens half on that section.
- Food tab at full height: one scroll container, no horizontal overflow, Places and Community both checked.

**`e2e/` assertions expected to change:** none.
