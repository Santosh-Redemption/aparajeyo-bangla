# Slice 04: Time bar

**Goal:** the news and weather time bars fit at 360px, can be used by thumb, and read naturally in Bangla. Fixes P0-4, P1-5, P1-7 and P2-4.

**Depends on:** Slice 03. **Decisions:** PRD 8, 9, 20–22.

## Files allowed

- `src/components/map/BstTimeBar.tsx`
- `src/components/map/NewsTimeBar.tsx`
- `src/components/map/WeatherTimeBar.tsx`
- `src/components/hud/MapHudV2.tsx` (only to pass `hideZoom`)
- `src/i18n/map.ts` (new strings only)
- `e2e/map-ux.spec.ts`

## Work

1. On mobile, lay out two rows, 96–112px in total. Row 1: live count, date, icon-only category button. Row 2: reset, slider, readout.
2. Give the slider a 44px hit area without changing its range, step or values.
3. Show a localized date label over the native date input. The input keeps its `aria-label`, its `max`, keyboard access and a visible focus ring, and still opens the picker.
4. Format counts with `formatNumber`. Show "লাইভ" in Bangla and "Live" in English.
5. On desktop, keep one row with an 8px gap above the dock.
6. Pass `hideZoom` only when the measured gap between the top column and bottom stack is too small for the full map controls. The existing sheet rule for `hideZoom` stays.

P2-4 in the audit says the bar spans almost the full desktop width. Its card is already capped at 660px, so only the gap needs fixing.

## Protected invariants checked

- `newsDate`, scrubber and `weatherHour` values, and the `date`, `time` and `hour` URL parameters, are unchanged.
- The weather test IDs (`weather-time-*`) keep working.
- Zoom buttons remain at `360×800` and `390×844` when they fit.

## Skill

`impeccable` `polish` and `harden`, then Playwright MCP for visual QA.

## Verification gate

- G1–G7.
- New e2e test at 360px in both languages: no horizontal overflow in the bar, and height at most 112px, with the category row closed.
- New e2e test: changing the date updates the URL with the same `YYYY-MM-DD` format as before.
- At `360×640` in the news lens with all banners: zoom buttons hide and nothing overlaps.

**`e2e/` assertions expected to change:** none.
