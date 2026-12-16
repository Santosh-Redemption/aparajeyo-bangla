# Slice 05: Dock labels

**Goal:** every dock item has a visible name. Fixes P1-4.

**Depends on:** Slice 03. **Decisions:** PRD 7, 21. [ADR 0002](../adr/0002-labelled-dock-over-canvas-coverage.md).

## Files allowed

- `src/components/hud/LensDock.tsx`
- `src/components/hud/MapHudV2.tsx`
- `e2e/qa-v2.spec.ts` (mobile coverage threshold only)
- `e2e/map-ux.spec.ts`
- `docs/map-ui-v2/SPEC.md` (§2.11 coverage and §2.5 text size only)

## Work

1. Show the icon beside the label when the dock has room, and over a 12px label when it has under about 560px. Use a container query on the dock's slot, not a viewport breakpoint.
2. Below 768px, the dock spans the available width.
3. Below 500px viewport height, stay icon-only through the existing `compact` prop.
4. Keep the alert count readable in both layouts.
5. Measure coverage at `390×844` and compare with Slice 00. If it is below 85%, lower the mobile threshold to 80% in the test and SPEC, and record both numbers. If it is below 80%, stop and report.

## Protected invariants checked

- Radio group and switch roles, `aria-label`s, arrow keys and test IDs.
- Hover preview of a lens still works, and clicking the active lens still returns to the plain map.
- Selected state does not rely on colour alone.

## Skill

`impeccable` `polish`, then Playwright MCP for visual QA. `design-taste-frontend` may be used for a spacing check only.

## Verification gate

- G1–G7.
- New e2e test: no dock label is clipped in either language at all four sizes, with the panel open and closed where the dock shows.
- `768×1024` with a panel open uses the stacked layout and does not touch the launcher.
- At `800×460`, dock buttons have no text, as today.

**`e2e/` assertions expected to change:** yes, one. The mobile coverage threshold in `qa-v2.spec.ts` may go from 0.85 to 0.80, based on the measurement. Desktop stays at 0.90.
