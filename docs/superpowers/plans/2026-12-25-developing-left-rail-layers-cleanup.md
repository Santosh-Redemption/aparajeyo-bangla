# Left-Rail Developing Trigger & Layers Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clean `LayersMenu` down to `Explored districts` (plus mobile lens filters, active crisis map view controls, and inline key fallback), move mobile Weather `Rain | Temp` into `WeatherTimeBar`, and promote active `Developing` events to a detached 1-click left-rail `DevelopingMenu` directly above `MapControls`.

**Architecture:** Extend `overlayHistory` for `'developing'` and update `resolveLayersButtonIndicator` to track `showExploredLayer` instead of removed switches. Extract reusable row helpers from `DevelopingEventsSection` into a new detached `DevelopingMenu` component mounted directly above `MapControls` inside `[data-hud-zone="map-controls"]`, backed by a pure `computeLeftRailHeights()` helper in `mapKeyHelpers.ts` so zoom collapse and `MapKeyV2` clearance stay exact on all viewports.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS v4, Zustand, Lucide React, `bun test`, Playwright

**Spec:** [docs/superpowers/specs/2026-12-25-developing-left-rail-layers-cleanup-design.md](../specs/2026-12-25-developing-left-rail-layers-cleanup-design.md)

## Global Constraints

- Static indicators only: zero pulsing animation on HUD triggers or badges.
- Mobile touch targets must be at least `44×44px` (`38×36px` visual button with `before:-inset-x-1 before:-inset-y-[3px]` matching `MapControls`).
- Full EN/BN localization via `t()` and `formatNumber()`, Light & Dark CSS tokens (`--hud-bg`, `--hud-solid`, `--hud-border`, `--alert-critical`, `--map-brand`).
- Single `[data-hud-zone="map-controls"]` zone containing both `<DevelopingMenu />` and `<MapControls />`, with zero HUD overlaps (`findOverlaps(boxes)` returns `[]`).
- No duplicate `weather-metric-rain` / `weather-metric-temp` testIds between desktop and mobile.
- Do not modify `LensDock` overlay switches (`overlay-option-weather`, `overlay-option-alerts`), `DevelopingEventDrawer`, `DevelopingEventStepper`, or MapLibre layer definitions.

## Review Focus

1. **Zero active developing events:** `DevelopingMenu` renders `null` and `computeLeftRailHeights` returns base heights with no phantom gap above `MapControls`. (Pinned in Task 2 & Task 4.)
2. **Phone Back button while `DevelopingMenu` is open:** Closes only `developingOpen` without mutating URL or map camera. (Pinned in Task 1.)
3. **Focus return after closing `DevelopingEventDrawer`:** Opening an event from `DevelopingMenu` and closing the drawer via Escape, close button, or mobile swipe-down restores focus to `developing-menu-toggle`. (Pinned in Task 2 & Task 5.)
4. **Short viewport or expanded desktop `MapKeyV2` with developing events active:** Collapses zoom buttons (`hideZoom`) before `DevelopingMenu` overlaps top banners. (Pinned in Task 4.)
5. **Mobile Weather overlay (`<768px`):** Exposes `weather-metric-rain` / `weather-metric-temp` inside expanded `WeatherTimeBar`, with zero Weather controls left in `LayersMenu` and zero duplicate testIds on desktop. (Pinned in Task 3 & Task 5.)

---

### Task 1: Extend `MobileOverlay` history and `resolveLayersButtonIndicator`

**Files:**
- Modify: `src/lib/overlayHistory.ts:9`
- Modify: `src/hooks/useOverlayHistory.ts:11-34`
- Modify: `src/components/hud/lensFilters.ts:47-94`
- Modify: `tests/unit/overlayHistory.test.ts`
- Modify: `tests/unit/lensFilters.test.ts`

**Interfaces:**
- Consumes: Existing `createOverlayHistory` and `LensFilterState`.
- Produces:
  - `export type MobileOverlay = 'ora' | 'passport' | 'layers' | 'developing';`
  - `useOverlayHistory(enabled: boolean, overlays: MobileOverlayControls): void` tracking `overlays.developing.open`
  - `export interface LayersButtonIndicatorInput { isMobile: boolean; lens: string; overlays: { alerts: boolean }; showExploredLayer: boolean; lensFailed: boolean; filterCount: number; }`
  - `resolveLayersButtonIndicator(input: LayersButtonIndicatorInput): LayersButtonIndicator`

Exact indicator rules for `resolveLayersButtonIndicator`:
- `mobileAlertsFilterActive = isMobile && overlays.alerts` (mobile still embeds `AlertsFilterStripV2` inside `LayersMenu`).
- `mobileLensFilterActive = isMobile && (lens === 'food' || lens === 'travel' || mobileAlertsFilterActive)`.
- `active = showExploredLayer || mobileLensFilterActive`.
- `badgeCount = isMobile ? filterCount : 0`.
- `showError = isMobile && lensFailed`.
- `showDot = showError || (active && badgeCount === 0)`.
- `dotColor`:
  - `showError` -> `'var(--alert-critical)'`
  - else `isMobile && lens === 'travel'` -> `'var(--lens-travel)'`
  - else `isMobile && lens === 'food'` -> `'var(--lens-food)'`
  - else `mobileAlertsFilterActive` -> `'var(--alert-critical)'`
  - else `showExploredLayer` -> `'var(--map-brand)'`
  - else `null`
- Desktop (`isMobile: false`) with `overlays.alerts: true` and `showExploredLayer: false` returns `{ active: false, showDot: false, dotColor: null, badgeCount: 0 }`.

- [ ] **Step 1: Write failing unit tests in `tests/unit/overlayHistory.test.ts` and `tests/unit/lensFilters.test.ts`**

Add test in `tests/unit/overlayHistory.test.ts`:
```ts
it('pushes one entry for developing menu and closes only developing on Back', () => {
  const t = setup();
  t.sync('developing');
  t.sync('developing');
  assert.equal(t.browser.depth(), 1);
  assert.equal(t.browser.history.state?.abOverlay, 'developing');
  assert.equal(t.userBack(), true);
  assert.deepEqual(t.closed, ['developing']);
  assert.equal(t.browser.depth(), 0);
});
```

Update `tests/unit/lensFilters.test.ts` `resolveLayersButtonIndicator` block to pass `showExploredLayer` (dropping `hasDevelopingEvents` and `overlays.weather`) and assert:
1. Mobile Travel/Food highlight with lens color when `filterCount === 0`.
2. Desktop Travel/Food or desktop `overlays.alerts: true` alone do NOT highlight Layers (`active: false, showDot: false, dotColor: null, badgeCount: 0`).
3. `showExploredLayer: true` highlights both desktop and mobile with `dotColor: 'var(--map-brand)'` when `badgeCount === 0`, and hides dot when mobile `badgeCount > 0`.
4. Mobile `lensFailed: true` prioritizes `dotColor: 'var(--alert-critical)'` and keeps `showDot: true` even when `badgeCount > 0`.
5. Mobile `overlays.alerts: true` with `filterCount === 0` highlights with `dotColor: 'var(--alert-critical)'`.

- [ ] **Step 2: Run tests to verify failure**

Run: `bun test tests/unit/overlayHistory.test.ts tests/unit/lensFilters.test.ts`
Expected: FAIL (type/value mismatches for `'developing'` and `showExploredLayer`).

- [ ] **Step 3: Implement changes in `src/lib/overlayHistory.ts`, `src/hooks/useOverlayHistory.ts`, and `src/components/hud/lensFilters.ts`**

- Add `'developing'` to `MobileOverlay` in `src/lib/overlayHistory.ts`.
- Read `const developing = enabled && overlays.developing.open;` and include it in `open` array and dependency list in `src/hooks/useOverlayHistory.ts`.
- Update `LayersButtonIndicatorInput` and `resolveLayersButtonIndicator` in `src/components/hud/lensFilters.ts` per the exact rules above.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/unit/overlayHistory.test.ts tests/unit/lensFilters.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/overlayHistory.ts src/hooks/useOverlayHistory.ts src/components/hud/lensFilters.ts tests/unit/overlayHistory.test.ts tests/unit/lensFilters.test.ts
git commit -m "feat(hud): add developing overlay history and explored-only Layers indicator"
```

---

### Task 2: Build detached `DevelopingMenu` component and shared event row helpers

**Files:**
- Modify: `src/components/hud/DevelopingEventsSection.tsx`
- Create: `src/components/hud/DevelopingMenu.tsx`
- Create: `tests/unit/developingMenu.test.ts`

**Interfaces:**
- Consumes: `useActiveDevelopingEvents()`, `DevelopingEventSummary`, `useMapStore`, `Popover`, `HudSurface`, `IconButton`, `formatNumber`, `t`.
- Produces:
  - From `src/components/hud/DevelopingEventsSection.tsx`:
    - `export function getDevelopingTierLabel(event: DevelopingEventSummary, isBn: boolean): string`
    - `export function orderDevelopingEvents(events: readonly DevelopingEventSummary[], activeId: string | null): { lead: DevelopingEventSummary; others: DevelopingEventSummary[] } | null`
    - `export function formatDevelopingTriggerAriaLabel(count: number, language: Language): string`
    - `export function DevelopingEventRow(props: { event: DevelopingEventSummary; active: boolean; testId: string; onOpen: () => void }): JSX.Element`
    - Existing `useActiveDevelopingEvents()` and default export kept intact until Task 3 cleans `LayersMenu` (so repo stays green between commits).
  - From `src/components/hud/DevelopingMenu.tsx`:
    - `export interface DevelopingMenuProps { open: boolean; onOpenChange: (open: boolean) => void; isMobile?: boolean; }`
    - `export default function DevelopingMenu(props: DevelopingMenuProps): JSX.Element | null`

Exact `DevelopingMenu` contract:
- Returns `null` when `events.length === 0`.
- Trigger wrapped in `<HudSurface>` matching `MapControls` rail width:
  - Desktop: `p-1`, button `h-9 min-h-9 w-9 min-w-9` (`44px` total surface height/width).
  - Mobile: `p-0`, button `h-[38px] min-h-[38px] w-9 min-w-9` with `before:absolute before:-inset-y-[3px] before:-inset-x-1 before:content-['']` (`>=44×44px` hit target).
- Trigger `<IconButton>` has `data-testid="developing-menu-toggle"`, `Radio` icon (`size={17}` / `18`), `active={open || activeId !== null}`, crimson accent (`text-[#b91c1c] dark:text-red-300` at rest; solid crimson fill when `open` or `activeId !== null`), `aria-label={formatDevelopingTriggerAriaLabel(events.length, language)}`, `tooltip` and `tooltipSide="right"`.
- Static count badge `<span data-testid="developing-menu-badge" aria-hidden="true">` showing `formatNumber(events.length, language)` (NO pulsing CSS classes such as `animate-pulse` or `animate-ping`).
- Popover: `<Popover open={open} onOpenChange={onOpenChange} side="right" align="start" disableEscapeKey portal centered={isMobile} aria-label={...}>`.
- Inside `<div data-testid="developing-menu-popover">`:
  - Header with `<span data-testid="developing-menu-count">` (`Developing (N)` / `চলমান ঘটনা (N)`), tier pill for `lead`, and mobile close button `<button data-testid="developing-menu-close">` (`h-11 w-11`).
  - Immediately expanded `<ul id="developing-events-list">` (no accordion toggle) rendering `lead` with `data-testid="developing-event-track"` and `aria-current={lead.id === activeId || undefined}`, then `others` with `data-testid={`developing-event-other-${event.id}`}`.
  - Clicking a row runs:
    1. `document.querySelector<HTMLElement>('[data-testid="developing-menu-toggle"]')?.focus({ preventScroll: true });`
    2. `onOpenChange(false);`
    3. `enterDevelopingEvent(id);`

- [ ] **Step 1: Write failing unit tests in `tests/unit/developingMenu.test.ts`**

Test:
1. `orderDevelopingEvents([], null)` returns `null`.
2. `orderDevelopingEvents([a, b, c], 'b')` puts `'b'` as `lead` and `[a, c]` as `others`; with `activeId = null`, puts `'a'` as `lead`.
3. `formatDevelopingTriggerAriaLabel(2, 'en')` includes `'Developing'` and `'2'`; for `'bn'`, includes `'চলমান'` and `'২'`.
4. Static source assertions on `src/components/hud/DevelopingMenu.tsx`:
   - Contains `developing-menu-toggle`, `developing-menu-badge`, `developing-menu-popover`, `developing-menu-count`, `developing-menu-close`, `developing-event-track`, `developing-event-other-`.
   - Does NOT contain `layers-developing-toggle`, `animate-pulse`, or `animate-ping`.
   - Focuses `[data-testid="developing-menu-toggle"]` before calling `onOpenChange(false)` and `enterDevelopingEvent`.
   - Returns `null` when `events.length === 0`.

- [ ] **Step 2: Run test to verify failure**

Run: `bun test tests/unit/developingMenu.test.ts`
Expected: FAIL (missing exports and `DevelopingMenu.tsx`).

- [ ] **Step 3: Export helpers from `src/components/hud/DevelopingEventsSection.tsx` and create `src/components/hud/DevelopingMenu.tsx`**

Implement the exact exported signatures and component contract above. Keep `DevelopingEventsSection` default export intact until Task 3.

- [ ] **Step 4: Run test to verify pass**

Run: `bun test tests/unit/developingMenu.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/hud/DevelopingEventsSection.tsx src/components/hud/DevelopingMenu.tsx tests/unit/developingMenu.test.ts
git commit -m "feat(hud): add detached left-rail DevelopingMenu component"
```

---

### Task 3: Clean up `LayersMenu` and move mobile Weather `Rain | Temp` to `WeatherTimeBar`

**Files:**
- Modify: `src/components/hud/LayersMenu.tsx`
- Modify: `src/components/map/WeatherTimeBar.tsx:180-220`
- Create: `tests/unit/layersMenuCleanup.test.ts`

**Interfaces:**
- Consumes: `resolveLayersButtonIndicator` (updated in Task 1), `SegmentedControl<WeatherUiMetric>` in `WeatherTimeBar`.
- Produces:
  - Cleaned `LayersMenu` keeping: `layers-explored-switch`, `layers-lens-filters` (mobile Food/Travel/Alerts filter strips), `layers-crisis-controls` (`Heatmap | Editorial`), and inline `MapKeyV2` fallback.
  - Cleaned `LayersMenu` removing: `layers-alerts-switch`, `layers-alerts-count`, `layers-weather-switch`, `layers-weather-metric`, `DevelopingEventsSection`, `layers-developing-dot`, `getNationalPriorityIssues` fetch, `getNewsService` alert count logic, and `activeAlertCount` / `entries` usage (keep `alertsStatus?: DataSourceStatus` for mobile `showAlertsFilters`).
  - `WeatherTimeBar`: renders `SegmentedControl<WeatherUiMetric>` with `data-testid="weather-metric-mobile"` and options `testId: 'weather-metric-rain'` / `testId: 'weather-metric-temp'` at the top of `topSlot` ONLY when `isMobile` is true (so desktop keeps only `WeatherFilterStripV2`'s metric toggle with zero duplicate testIds).

- [ ] **Step 1: Write failing unit tests in `tests/unit/layersMenuCleanup.test.ts`**

Static contract assertions on `LayersMenu.tsx` and `WeatherTimeBar.tsx`:
1. `LayersMenu.tsx` includes `layers-explored-switch`, `layers-lens-filters`, `layers-crisis-controls`, `showExploredLayer`, and static imports for `FoodFilterStripV2`, `TravelFilterStripV2`, `AlertsFilterStripV2`.
2. `LayersMenu.tsx` does NOT include `layers-alerts-switch`, `layers-alerts-count`, `layers-weather-switch`, `layers-weather-metric`, `DevelopingEventsSection`, `layers-developing-dot`, or `getNationalPriorityIssues`.
3. `WeatherTimeBar.tsx` renders `SegmentedControl` with `data-testid="weather-metric-mobile"`, `weather-metric-rain`, and `weather-metric-temp` gated strictly by `isMobile`.

- [ ] **Step 2: Run test to verify failure**

Run: `bun test tests/unit/layersMenuCleanup.test.ts`
Expected: FAIL (old switches still in `LayersMenu.tsx`, mobile metric toggle not in `WeatherTimeBar.tsx`).

- [ ] **Step 3: Edit `src/components/hud/LayersMenu.tsx` and `src/components/map/WeatherTimeBar.tsx`**

- Update `LayersMenu.tsx`: remove Alerts switch/count fetch, Weather switch, mobile Weather metric toggle, `DevelopingEventsSection`, `layers-developing-dot`, and unused imports; pass `showExploredLayer` into `resolveLayersButtonIndicator`. Update `buttonName` to omit developing-events text (that now belongs to `DevelopingMenu`).
- Update `WeatherTimeBar.tsx`: import `SegmentedControl` from `@/components/hud/primitives` and prepend the `isMobile` metric switcher (`weather-metric-mobile`, `weather-metric-rain`, `weather-metric-temp`, `fullWidth`, `className="shadow-none"`) in `topSlot` above `dryNotice` / `colorKey`.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/unit/layersMenuCleanup.test.ts tests/unit/lensFilters.test.ts tests/unit/weatherUi.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/hud/LayersMenu.tsx src/components/map/WeatherTimeBar.tsx tests/unit/layersMenuCleanup.test.ts
git commit -m "feat(hud): remove Alerts/Weather/Developing from LayersMenu and move mobile metric to WeatherTimeBar"
```

---

### Task 4: Wire `DevelopingMenu` into `MapHudV2` left rail with height math, coordination, and mobile Back

**Files:**
- Modify: `src/components/hud/mapKeyHelpers.ts`
- Modify: `src/components/hud/MapHudV2.tsx`
- Create: `tests/unit/leftRailHeight.test.ts`

**Interfaces:**
- Consumes: `DevelopingMenu` (Task 2), `useActiveDevelopingEvents` (Task 2), `useOverlayHistory` with `'developing'` (Task 1), cleaned `LayersMenu` (Task 3).
- Produces:
  - In `src/components/hud/mapKeyHelpers.ts`:
    - `export const MAP_CONTROLS_FULL_HEIGHT_PX = 204;`
    - `export const MAP_CONTROLS_COMPACT_HEIGHT_PX = 132;`
    - `export const PHONE_CONTROLS_FULL_HEIGHT_PX = 198;`
    - `export const PHONE_CONTROLS_COMPACT_HEIGHT_PX = 122;`
    - `export const DEVELOPING_TRIGGER_SLOT_DESKTOP_PX = 52;` (`44px` trigger + `8px` gap)
    - `export const DEVELOPING_TRIGGER_SLOT_MOBILE_PX = 44;` (`38px` trigger + `6px` gap)
    - `export function computeLeftRailHeights(input: { isMobile: boolean; hasDevelopingEvents: boolean }): { fullHeightPx: number; compactHeightPx: number }`

- [ ] **Step 1: Write failing unit tests in `tests/unit/leftRailHeight.test.ts`**

Test:
1. `{ isMobile: false, hasDevelopingEvents: false }` -> `{ fullHeightPx: 204, compactHeightPx: 132 }`.
2. `{ isMobile: false, hasDevelopingEvents: true }` -> `{ fullHeightPx: 256, compactHeightPx: 184 }`.
3. `{ isMobile: true, hasDevelopingEvents: false }` -> `{ fullHeightPx: 198, compactHeightPx: 122 }`.
4. `{ isMobile: true, hasDevelopingEvents: true }` -> `{ fullHeightPx: 242, compactHeightPx: 166 }`.
5. Assert `computeDesktopControlsTopPx` with `hasDevelopingEvents: true` shifts rail upward cleanly above expanded `MapKeyV2` without falling below `topClearancePx`.

- [ ] **Step 2: Run test to verify failure**

Run: `bun test tests/unit/leftRailHeight.test.ts`
Expected: FAIL (`computeLeftRailHeights` not exported).

- [ ] **Step 3: Implement `computeLeftRailHeights` in `src/components/hud/mapKeyHelpers.ts` and wire `DevelopingMenu` into `src/components/hud/MapHudV2.tsx`**

In `MapHudV2.tsx`:
1. Import `DevelopingMenu` from `./DevelopingMenu`, `useActiveDevelopingEvents` from `./DevelopingEventsSection`, and `computeLeftRailHeights` from `./mapKeyHelpers`.
2. Add `const [developingOpen, setDevelopingOpen] = useState(false);` and `handleDevelopingChange(next: boolean)` mutually exclusive with `overflow`, `layers`, `bell`, `foodMore`, `travelMore`, `alertsMore`.
3. Close `developingOpen` inside every other popover handler, `handleLensSelect`, and `useMapKeyboard` `onClosePopover` (and include `developingOpen` in `hasOpenPopover`).
4. Add `developing: { open: developingOpen, close: () => setDevelopingOpen(false) }` to `useOverlayHistory`.
5. Compute `const hasDevelopingEvents = useActiveDevelopingEvents().length > 0;` and replace hardcoded rail heights with `const { fullHeightPx: controlsFullHeight, compactHeightPx: controlsCompactHeight } = computeLeftRailHeights({ isMobile, hasDevelopingEvents });`.
6. Use `controlsCompactHeight` in `maxKeyRoomPx` so desktop bottom-left `MapKeyV2` leaves room for the trigger + compact controls.
7. Inside `[data-hud-zone="map-controls"]`, add `flex flex-col items-center gap-2 max-md:gap-1.5` and render `<DevelopingMenu open={developingOpen} onOpenChange={handleDevelopingChange} isMobile={isMobile} />` immediately above `<MapControls ... />`.
8. Stop passing `activeAlertCount` to `<LayersMenu />`.

- [ ] **Step 4: Run unit tests and typecheck**

Run: `bun test tests/unit/leftRailHeight.test.ts && bun run typecheck`
Expected: PASS, 0 TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/hud/mapKeyHelpers.ts src/components/hud/MapHudV2.tsx tests/unit/leftRailHeight.test.ts
git commit -m "feat(hud): mount DevelopingMenu above MapControls with rail height math"
```

---

### Task 5: Update E2E specs and verify full unit, typecheck, lint, and E2E suites

**Files:**
- Modify: `e2e/developing-events.spec.ts`
- Modify: `e2e/map-smoke.spec.ts`
- Modify: `e2e/hud-v2.spec.ts`
- Modify: `e2e/map-ux.spec.ts`
- Modify: `e2e/weather-v2.spec.ts`

Exact updates:
- `e2e/map-smoke.spec.ts`: toggle Alerts & Weather via `LensDock` (`overlay-option-alerts`, `overlay-option-weather`) instead of `LayersMenu` switches.
- `e2e/hud-v2.spec.ts`: assert `layers-menu-popover` has `layers-explored-switch` and does NOT have `layers-alerts-switch`, `layers-alerts-count`, or `layers-weather-switch`; toggle Alerts & Weather via `LensDock`.
- `e2e/developing-events.spec.ts`: replace `layers-developing-dot` / `layers-menu-toggle` / `layers-developing-toggle` with `developing-menu-toggle`, `developing-menu-badge`, and `developing-menu-popover`; verify 1-click open shows `SPOTLIGHT.title_en` and `developing-event-track` directly (also in Food lens).
- `e2e/map-ux.spec.ts`:
  - Replace `layers-developing-dot` assertions with `developing-menu-toggle` / `developing-menu-badge`.
  - Update `openSpotlightEvent` to click `developing-menu-toggle` → `developing-event-track` (1 fewer click) and assert `developing-menu-popover` closes.
  - Update focus-return assertions from `layers-menu-toggle` to `developing-menu-toggle` for `kind === 'event'`.
  - Update `layers-developing-count` → `developing-menu-count` and remove `layers-developing-toggle` accordion assertions (verify `DevelopingMenu` list is visible immediately on open, and `LayersMenu` holds only `Explored districts` + inline `MapKeyV2` on narrow screens).
- `e2e/weather-v2.spec.ts`: in mobile viewport (`390×844`), click `time-scrubber-mobile-toggle` and verify `weather-metric-mobile`, `weather-metric-rain`, and `weather-metric-temp` toggle cleanly; verify desktop has no duplicate `weather-metric-temp` count (`toHaveCount(1)`).

- [ ] **Step 1: Update the 5 Playwright E2E spec files**

Apply the exact updates listed above.

- [ ] **Step 2: Run typecheck, lint, and full unit test suite**

Run: `bun run typecheck && bun run lint && bun run test:unit`
Expected: All pass with 0 errors.

- [ ] **Step 3: Build & run targeted Playwright E2E specs**

Run: `NEXT_PUBLIC_E2E=1 bun run build && bunx playwright test e2e/developing-events.spec.ts e2e/map-smoke.spec.ts e2e/hud-v2.spec.ts e2e/weather-v2.spec.ts e2e/map-ux.spec.ts`
Expected: Targeted E2E tests pass (or report any environment-gated skips clearly).

- [ ] **Step 4: Commit**

```bash
git add e2e/developing-events.spec.ts e2e/map-smoke.spec.ts e2e/hud-v2.spec.ts e2e/map-ux.spec.ts e2e/weather-v2.spec.ts
git commit -m "test(e2e): update HUD, Layers, Developing, and Weather specs for left-rail trigger"
```
