# Slice 10: Motion

**Goal:** the sheet follows the finger, transitions can be interrupted, and nothing loops.

**Depends on:** Slice 09. **Decision:** PRD 26.

## Files allowed

- `src/components/hud/MapPanel.tsx`
- `src/components/hud/NationalNewsBanner.tsx`
- `src/components/hud/SearchComboboxV2.tsx` (transition classes only)
- `src/components/map/NewsTimeBar.tsx`
- `src/components/map/DevelopingEventStepper.tsx` (transition classes only)
- `src/components/drawer/drawerShell.ts`
- `src/components/drawer/NewsPinDrawer.tsx`
- `src/components/drawer/AlertDetailDrawer.tsx`
- `src/components/drawer/DevelopingEventDrawer.tsx`
- `e2e/map-ux.spec.ts`

## Work

1. Track the finger 1:1 between detents instead of limiting movement to −120px and +180px. Settle in 200ms. Keep `snapDetentFromDrag` and its thresholds.
2. Let a new drag take over while the sheet is still settling, without a jump.
3. Replace `transition-all` in the files above with the properties that change.
4. Use the existing motion tokens. Drawers move from 300ms `ease-in-out` to 200ms `ease-out`.
5. Remove the 6-second headline rotation and the pulsing live dot. The national banner shows the first story. No unit or e2e test refers to the rotation.
6. Under reduced motion, changes are instant. Finger tracking stays, because the user drives it.

Loading spinners and skeletons are not affected.

## Protected invariants checked

- `src/lib/mapSheet.ts` is not edited, and its tests pass.
- The handle still works as a button, without dragging.
- The map canvas does not remount, and map padding changes only when a detent settles.

## Skill

`emilkowalski/skills`: `gestures` for the sheet, `interrupt-ui` for the interruption check, `animate` for curves and timing. Playwright MCP for visual QA.

## Verification gate

- G1–G7.
- New e2e test: during a drag, the sheet edge stays within 2px of the pointer inside the allowed range. Releasing settles on the detent that `snapDetentFromDrag` returns.
- Reversing a drag while the sheet settles causes no jump.
- With reduced motion on, the checks above pass and no transition runs.
- A performance trace of a sheet drag before and after, with 4× CPU slowdown. Report the numbers; if frames get worse, stop and report.

**`e2e/` assertions expected to change:** none. Existing detent tests must pass unedited.
