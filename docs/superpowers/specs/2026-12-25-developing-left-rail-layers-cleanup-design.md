# Left-Rail Developing Trigger & Layers Cleanup — Design

**Date:** 2026-12-25  
**Status:** Approved  
**Selected Mock:** Mock 1 — Left Rail Dedicated Trigger  

## Intent & Why

`Alerts` and `Weather` already live as direct orthogonal overlay switches in the bottom `LensDock` (`overlay-option-alerts` and `overlay-option-weather`), making their duplicate switches inside `LayersMenu` redundant. Meanwhile, active `Developing` events were buried behind two clicks inside `LayersMenu` (Layers button → collapsed Developing accordion).

Removing `Alerts` and `Weather` from `LayersMenu` leaves `Explored districts` as the clean layer toggle (plus mobile lens filters, active crisis map view controls, and inline `MapKeyV2` fallback). Promoting `Developing` to a detached left-rail trigger right above `MapControls` gives developing events one-click access in the exact same position across desktop and mobile with zero collisions against top banners, filter strips, or the bottom dock.

## Goals

- Remove the `Alerts` switch (`layers-alerts-switch`, `layers-alerts-count`), `Weather` switch (`layers-weather-switch`), and `DevelopingEventsSection` from `LayersMenu`.
- Keep `Explored districts` (`layers-explored-switch`), mobile embedded lens filter strips (`layers-lens-filters`), active crisis map view controls (`layers-crisis-controls`), and inline `MapKeyV2` fallback in `LayersMenu`.
- Move the mobile Weather `Rain | Temp` segmented toggle out of `LayersMenu` into `WeatherTimeBar`'s expanded mobile `topSlot`.
- Add a detached left-rail `DevelopingMenu` component directly above `MapControls` (`8px` gap on desktop, `6px` gap on mobile) that renders only when active developing events > 0 and opens straight to the expanded event list (no nested accordion).
- Wire Escape dismissal, popover mutual exclusion, mobile Back (`useOverlayHistory`), focus restoration to `developing-menu-toggle`, and updated `MapHudV2` left-rail height math.

## Non-Goals

- Do not modify `LensDock` overlay switches (`overlay-option-weather`, `overlay-option-alerts`).
- Do not modify `DevelopingEventDrawer`, `DevelopingEventStepper`, or MapLibre layer definitions.

## Anti-Goals

- No pulsing CSS animations on HUD triggers or badges (static indicators only, matching `AlertBell` and `e2e/map-ux.spec.ts`).
- No HUD zone overlap (`findOverlaps(boxes)` stays `[]`).
- No phantom vertical gap above `MapControls` when 0 developing events are active.
- No two-click nested accordion inside `DevelopingMenu`.

## Constraints

- **Static indicators only:** Zero pulsing animation on `DevelopingMenu` trigger or count badge.
- **Mobile touch targets:** Minimum `44×44px` hit area (`38×36px` visual button with `before:-inset-x-1 before:-inset-y-[3px]` matching `MapControls`).
- **Localization & Theme:** Full EN/BN copy via `t()` / `formatNumber()`, Light & Dark Bengal Editorial tokens (`--hud-bg`, `--hud-solid`, `--hud-border`, `--alert-critical`, `--map-brand`).
- **Single HUD zone:** Keep `DevelopingMenu` inside `[data-hud-zone="map-controls"]` directly above `<MapControls />` so `findOverlaps` treats the left rail as one cohesive zone.
- **Unique testIds:** Never render duplicate `weather-metric-rain` / `weather-metric-temp` testIds simultaneously across desktop and mobile.

## Approaches Considered

| Approach | Summary | Decision |
|---|---|---|
| **Mock 1 — Left Rail Dedicated Trigger** | Detached crimson `Radio` + localized count badge directly above `MapControls`. Identical on desktop & mobile, 1-click list access, zero banner/filter/dock collisions. | **Selected** |
| Mock 2 — Top-Left Banner Card/Pill | Reuses `BannerCard` / `BannerPill` in `banners` column under Search. High headline visibility, but stacks too tall with `CriticalAlertBanner` & `NationalNewsBanner`. | Rejected |
| Mock 3 — Top-Right App Island Pill | Live pill beside `Passport` and `AlertBell`. Crowds narrow `360–390px` phone top bars next to Search, Bell, and Overflow. | Rejected |
| Mock 4 — Top-Center Editorial Ticker | Centered pill with spotlight headline between Search and `app-island`. Must jump rows whenever Food/Travel/Weather/Alerts filter strips open. | Rejected |
| Mock 5 — Bottom Dock Companion Pill | Detached pill beside `LensDock` (opposite `Ora` on mobile). Competes with horizontal tablet space, `NewsTimeBar`/`WeatherTimeBar`, and `Ora`. | Rejected |

## Decided Details

- **Mobile Weather `Rain | Temp` control:** Moved out of `LayersMenu` into `WeatherTimeBar`'s `topSlot` when `isMobile` is true, so `LayersMenu` retains zero Weather controls.
- **Active Crisis `Heatmap | Editorial` controls:** Kept in `LayersMenu` because they control map visual layers, keeping `DevelopingMenu` a clean 1-click event picker.
- **`resolveLayersButtonIndicator`:** Drops `hasDevelopingEvents`, `overlays.weather`, and desktop `overlays.alerts` dot triggers. Adds `showExploredLayer: boolean` (highlights Layers with `dotColor: 'var(--map-brand)'` on both desktop and mobile when `badgeCount === 0`), while preserving mobile lens filter badges, mobile `overlays.alerts` embedded-filter activation, and mobile lens failure error dot.

## Left to Builder

- Exact Tailwind spacing polish within the constraints above.
- Helper refactoring and test updates across unit and E2E suites.
