# Map UI v2 — Implementation Progress

## Chunk Checklist

- [x] **Chunk 0** — Recon and safety net (no product changes)
- [x] **Chunk 1** — Critical fixes (no redesign)
- [x] **Chunk 2** — Map module refactor (no behaviour change)
- [x] **Chunk 3** — State model v2 with a compatibility layer (no visible change)
- [x] **Chunk 4** — Calm defaults (ships to production)
- [x] **Chunk 5** — Plain-language bilingual copy (ships to production)
- [x] **Chunk 6** — Design tokens and accessible HUD primitives
- [x] **Chunk 7** — Map UI v2 flag and layout zones
- [x] **Chunk 8** — Lens dock and Layers menu (v2 only)
- [x] **Chunk 9** — Alerts: bell, escalation and outline styling (v2 only)
- [x] **Chunk 10** — Food lens: grouped filters, single-hue pins, contextual key (v2 only)
- [x] **Chunk 11** — District and place panels: content (v2 only)
- [x] **Chunk 12** — Responsive panel, mobile sheet, focus and Escape (v2 only)
- [x] **Chunk 13** — Unified, accessible search (v2 only)
- [x] **Chunk 14** — URL state, back button and sharing (v2 only)
- [x] **Chunk 15** — QA and cutover to v2
- [x] **Chunk 16** — Remove v1 (after one release with no rollback)
- [x] **Chunk 17** — Overlay registry and analytics (future-ready)

---

## Chunk Log

### Chunk 0 — Recon and safety net
- **Files added:**
  - `docs/map-ui-v2/SPEC.md`
  - `docs/map-ui-v2/BASELINE.md`
  - `docs/map-ui-v2/PROGRESS.md`
  - `playwright.config.ts`
  - `e2e/map-smoke.spec.ts`
  - `tests/unit/baseline.test.ts`
- **Files modified:**
  - `package.json`, `bun.lock` (added `@playwright/test` devDependency; added `typecheck`, `test:unit`, `test:e2e`, `verify` scripts; synced `thamen-bhai@0.2.0` already declared in `package.json`)
  - `eslint.config.mjs` (ignored generated `public/maplibre/**`, `playwright-report/**`, `test-results/**`; downgraded pre-existing `DistrictDrawer.tsx:42` `react-hooks/set-state-in-effect` error to `warn` with TODO)
  - `.gitignore` (ignored `/playwright-report`, `/test-results`)
  - `data-testid` attributes only under `src/`: `src/components/hud/LeftLayerRail.tsx`, `src/components/hud/TopSearchBar.tsx`, `src/components/map/FoodFilterBar.tsx`, `src/components/map/MapControls.tsx`, `src/components/drawer/DistrictDrawer.tsx`
- **Verify result:** `bun run verify` **PASSED** (0 TS errors; 0 ESLint errors / 6 warnings; 188 unit tests pass; production build passes; 4 Playwright smoke tests pass + 1 `test.fixme` skipped).
- **Manual check:** Visually inspected `/` at `1440×900` and `375×812` via Playwright screenshots; layout, colours, copy, and behaviour are completely unchanged from `bc6c15d`.

### Chunk 1 — Critical fixes (no redesign)
- **Files added:**
  - `src/lib/mapTooltip.ts` (`escapeHtml`, `computeClampedTooltipPosition`, DOM-only `textContent` tooltip renderers `renderDistrictTooltip`, `renderFoodClusterTooltip`, `renderFoodPinTooltip`, and `showClampedTooltip`)
  - `tests/unit/tooltip.test.ts` (unit tests for `<img src=x onerror=alert(1)>` literal rendering and viewport-edge clamping)
- **Files modified:**
  - `src/components/map/BangladeshMap.tsx` (added always-visible `districts-hit` fill layer with `fill-opacity: 0` below all visual/pin layers; moved district hover/click from `districts-fill` to `districts-hit`; replaced all tooltip `innerHTML` with `textContent` DOM builders + clamped positioning; hid tooltips on `movestart`/`dragstart`/`zoomstart` and touch pointers; enabled single MapLibre `AttributionControl` with `compact` on `<768px`; added `data-testid="map-tooltip"`)
  - `src/app/globals.css` (defined `.no-scrollbar` utility)
  - `e2e/map-smoke.spec.ts` (enabled Chunk 0 `fixme` test `d` verifying hover tooltip + district click with all layers OFF; verified `.maplibregl-ctrl-attrib` visibility)
  - `README.md` (updated Food Map v0.4 endpoints/components and frontend `verify` scripts per user request)
- **Verify result:** `bun run verify` **PASSED** (0 TS errors; 0 ESLint errors / 6 warnings; 194/194 unit tests pass including 6 new tooltip tests; production build passes; 5/5 Playwright smoke tests pass with 0 skipped).
- **Manual check:** Verified at `1440×900` with Priority OFF: clicking Dhaka (centre), Bandarban (SE edge), and Sylhet (NE edge) opens their drawers; hovering Cox's Bazar near the bottom edge clamps the tooltip `>= 16px` inside the viewport (`y: 791, h: 68` on `900px` height); basemap/OSM `AttributionControl` is visible at both `1440×900` and `375×812`; touch emulation (`hasTouch: true`) suppresses tooltips (`isVisible === false`).

### Chunk 2 — Map module refactor (no behaviour change)
- **Files added:**
  - `src/components/map/MapContext.tsx` (`MapProvider`, `useMapInstance`, `useSetMapInstance`)
  - `src/components/map/layers/types.ts`, `districts.ts`, `priority.ts`, `news.ts`, `labels.ts`, `food.ts`, `index.ts` (pure MapLibre layer/source specs + GeoJSON enrichment helpers)
  - `src/components/map/installMapLayers.ts` (`installMapLayers`, `syncMapLayerState`, `buildTransformedStyle`, `CUSTOM_MAP_LAYER_IDS`)
  - `src/components/map/tooltip.ts` (map tooltip re-export facade over `src/lib/mapTooltip.ts`)
  - `src/components/map/hooks/useDistrictInteractions.ts` (hover/touch/click handlers, `flyToDistrict`, layer visibility & language sync)
  - `src/components/map/hooks/useFoodPinsSync.ts` (Food API fetch, `moveend` debounce, ranked list sync, selected feature-state & fly-to)
- **Files modified:**
  - `src/components/map/BangladeshMap.tsx` (reduced from ~1,650 lines to 253 lines; calls idempotent `installMapLayers` on `style.load`, `idle`, and theme swaps; gates `window.__aparajeyo_map` behind `NODE_ENV !== 'production' || NEXT_PUBLIC_E2E === '1'`)
  - `src/components/map/MapControls.tsx` (migrated zoom/reset buttons to `useMapInstance()`, removing all production reads of `window.__aparajeyo_map`)
  - `src/components/MapShell.tsx` (wrapped map HUD & canvas in `<MapProvider>`)
  - `package.json` (`verify` runs `NEXT_PUBLIC_E2E=1 bun run build` before `playwright test`)
  - `e2e/map-smoke.spec.ts` (added test `g`: double theme switch preserves all custom layer IDs and district click behaviour)
  - `docs/map-ui-v2/BASELINE.md` (recorded `window.__aparajeyo_map` gating condition and zero production reads)
- **Verify result:** `bun run verify` **PASSED** (0 TS errors; 0 ESLint errors / 5 warnings — pre-existing `BangladeshMap.tsx` `exhaustive-deps` warning resolved; 194/194 unit tests pass; production build passes; **6/6 Playwright smoke tests pass**).
- **Manual check:** Verified toggling every active layer (`priority`, `news`, `civic`, `food`), switching theme twice (`dark → light → dark`), switching language (`EN ↔ BN`), and clicking districts — identical to `main`. Zero production reads of `window.__aparajeyo_map`.

### Chunk 3 — State model v2 with a compatibility layer (no visible change)
- **Files added:**
  - `tests/unit/mapStore.test.ts` (7 unit tests covering exclusive lens no-op, `setLens` place/story clearing & district section syncing, `selectDistrict` source-first routing, `toggleLayer` compatibility, and SSR-safe `localStorage` persistence)
- **Files modified:**
  - `src/store/useMapStore.ts` (added `lens`, `overlays`, `selection`, `panel` + v2 actions `setLens`, `setOverlay`, `selectDistrict`, `selectPlace`, `selectStory`, `setPanelSection`, `setPanelDetent`, `closePanel`, `hydratePreferences`; derived `activeLayers` via `deriveActiveLayers(lens, overlays)`; mapped `toggleLayer`/`enableLayer` onto v2 actions; added SSR-guarded `localStorage` persistence for `ab.theme` and `ab.lang`; removed unused `isPriorityModalOpen`, `setIsPriorityModalOpen`, `SignalCalibrationValues`, `signalCalibration`, `applyCalibrationToMap` which had 0 external usages per `BASELINE.md §4.4`)
  - `src/components/MapShell.tsx` (added `useLayoutEffect` calling `hydratePreferences()` before first paint)
- **Verify result:** `bun run verify` **PASSED** (0 TS errors; 0 ESLint errors / 5 warnings; **201/201 unit tests pass**; production build passes; **6/6 Playwright smoke tests pass**).
- **Manual check:** Verified on live `/` rail toggles: initial `{"priority":true,"news":true,"civic":true,"food":false}`; turning Food ON switches News OFF (`{"priority":true,"news":false,"civic":true,"food":true}`); turning News ON switches Food OFF; Priority and Civic toggle independently; switching to Light + Bangla and reloading preserves `data-theme="light"` and Bangla placeholder (`জেলা বা সংবাদ খুঁজুন…`).

### Chunk 4 — Calm defaults (ships to production)
- **Files added:**
  - `src/lib/geo/districtCodes.ts` (all 64 Bangladesh districts from `public/data/bangladesh-districts.geojson`: `slugToPcode`, `pcodeToSlug`, `getDistrictName(slugOrPcode, lang)`)
  - `tests/unit/districtCodes.test.ts` (round-trip and non-empty EN/BN name verification for all 64 districts)
- **Files modified:**
  - `src/store/useMapStore.ts` (calm first-visit defaults: `lens: 'map'`, `overlays: { alerts: false, labels: 'auto' }`, `theme: readStoredTheme() ?? 'light'`)
  - `src/components/map/MapLegend.tsx` (collapsed by default; shows only sections for active layers; hides toggle completely when neither alerts nor food is active; preserves Food attribution footer when Food is active)
  - `src/components/hud/PriorityTicker.tsx` (renders only when alerts are on; removed `animate-ping` pulse and auto-rotate interval; improved light-theme dropdown header contrast)
  - `src/components/hud/LeftLayerRail.tsx` (filtered out locked "Coming Soon" buttons while preserving their types/IDs)
  - `src/components/map/FoodFilterBar.tsx` & `src/components/map/FoodRankedList.tsx` (display localized district name e.g. `Dhaka` / `ঢাকা` via `getDistrictName` instead of raw `BD3026`)
  - `tests/unit/mapStore.test.ts` (updated default-state assertions for calm defaults)
  - `e2e/map-smoke.spec.ts` (added test `h` verifying cleared-storage plain light first load, no alert fill/news circles/stubs/ticker/legend, clickable districts, collapsed legend & static ticker on alerts ON, and persisted dark theme across reload)
- **Verify result:** `bun run verify` **PASSED** (0 TS errors; 0 ESLint errors / 5 warnings; **203/203 unit tests pass**; production build passes; **7/7 Playwright smoke tests pass**).
- **Manual check:** Visually verified calm light Carto Positron map at `1440×900` and `375×812` — crisp light HUD legibility, no fills/ticker/legend/stubs on first load; verified `/?overlay=food&district=BD3026` shows `Dhaka` (EN) and `ঢাকা` (BN) with no `BD3026`; verified alerts ON reveals collapsed legend + static ticker; verified dark theme persists across reload.

### Chunk 5 — Plain-language bilingual copy (ships to production)
- **Files added:**
  - `src/i18n/map.ts` (typed `MAP_COPY` EN/BN dictionary covering every row of `SPEC.md §2.6` plus all remaining HUD/map/drawer strings; `t()`, `formatNumber()`, `formatDecimal()`, `formatCompactNumber()`, `formatRelativeTime()`, `severityLabel()`, `newsCategoryLabel()`, `latinCaps()`)
  - `tests/unit/i18n.test.ts` (key-parity test asserting non-empty EN & BN for every key, Bengali numeral formatting, placeholder interpolation, severity mapping, and `latinCaps`)
- **Files modified:**
  - `src/components/hud/LeftLayerRail.tsx`, `src/components/hud/TopSearchBar.tsx`, `src/components/hud/PriorityTicker.tsx`
  - `src/components/map/MapControls.tsx`, `src/components/map/MapLegend.tsx`, `src/components/map/FoodFilterBar.tsx`, `src/components/map/FoodRankedList.tsx`, `src/components/map/hooks/useDistrictInteractions.ts`, `src/components/map/hooks/useFoodPinsSync.ts`, `src/lib/mapTooltip.ts`
  - `src/components/drawer/DistrictDrawer.tsx`, `src/components/drawer/PriorityTab.tsx`, `src/components/drawer/NewsAggregatorTab.tsx`, `src/components/drawer/CivicInfoTab.tsx`, `src/components/drawer/FoodPinDrawer.tsx`, `src/components/drawer/FoodReviewsSection.tsx`
  - `src/components/MapShell.tsx`, `src/app/home/page.tsx` (keep `<html lang>` in sync with `language` state)
  - `src/app/globals.css` (`html[lang="bn"]` sets Anek Bangla + `line-height: 1.55`)
  - `e2e/map-smoke.spec.ts` (added `<html lang="bn">` assertion in test `f`)
- **Verify result:** `bun run verify` **PASSED** (0 TS errors; 0 ESLint errors / 4 warnings — pre-existing unused `ExternalLink` in `PriorityTab.tsx` removed; **207/207 unit tests pass**; production build passes; **7/7 Playwright smoke tests pass**).
- **Manual check:** Visually verified Bangla UI at `1440×900` and `375×812` — `<html lang="bn">` synced, Anek Bangla rendering cleanly with no uppercase/letter-spacing distortion, counts use Bengali digits (`৮টি সতর্কতা`, `১৮ দিন আগে`), legend shows `প্রতীক`, tabs show `সতর্কতা` / `খবর` / `একনজরে`, no truncation or overlap.

### Chunk 6 — Design tokens and accessible HUD primitives
- **Files added:**
  - `src/styles/mapTokens.ts` (canonical light/dark HUD & map tokens matching `globals.css`)
  - `src/components/hud/primitives/HudSurface.tsx` (translucent surface with backdrop blur, hairline border, and token elevation)
  - `src/components/hud/primitives/IconButton.tsx` (44×44px target, required `aria-label`, brand focus ring, fine-pointer-only tooltip via `.hud-tooltip-fine`)
  - `src/components/hud/primitives/Chip.tsx` (`aria-pressed`, visually 36px with 44px vertical touch target via `before:-inset-y-1`)
  - `src/components/hud/primitives/SegmentedControl.tsx` (`role="radiogroup"`, arrow/Home/End wrap, roving `tabIndex`)
  - `src/components/hud/primitives/Popover.tsx` (anchored dialog, focuses inside on open, Escape/outside-click dismiss, returns focus to trigger on close)
  - `src/components/hud/primitives/Switch.tsx` (`role="switch"`, `aria-checked`, 44px height, Space/Enter toggle)
  - `src/components/hud/primitives/index.ts` (barrel exports)
  - `tests/unit/tokens.test.ts` (WCAG 2.2 AA contrast verification for all light & dark tokens)
  - `tests/unit/primitives.test.ts` (keyboard behaviour tests for `SegmentedControl`, `Popover`, and `Switch`)
- **Files modified:**
  - `src/app/globals.css` (added Map UI v2 light/dark CSS custom properties, `@media (prefers-reduced-motion: reduce)` zeroing `--motion-fast`/`--motion-base`, `@theme inline` mappings, and `.hud-tooltip-fine`)
  - `src/components/map/MapControls.tsx` (rebuilt using `HudSurface` and `IconButton`, preserving position and functionality)
- **Verify result:** `bun run verify` **PASSED** (0 TS errors; 0 ESLint errors / 4 warnings; **217/217 unit tests pass** across 10 files; production build passes; **7/7 Playwright smoke tests pass**).
- **Manual check:** Verified on live `/` via Playwright in both light and dark themes: all 4 `MapControls` buttons measure `44×44px`, keyboard Tab traverses every control with a crisp visible brand focus ring (`#005a43` light / `#10b981` dark), and fine-pointer tooltips appear on hover/focus without clipping.

### Chunk 7 — Map UI v2 flag and layout zones
- **Files added:**
  - `src/hooks/useMapUiVersion.ts` (`useMapUiVersion`, `resolveMapUiVersion`, `parseMapUiVersion`, `parseEnvUiVersion`, `getDefaultMapUiVersion`; precedence: `?ui=v1|v2` persisted in `sessionStorage['ab.ui']` → `NEXT_PUBLIC_MAP_UI_V2` → `'v1'`)
  - `src/lib/mapPadding.ts` (`computeV2PanelInsets`, `computeV2MapPadding` for `--panel-inset-left`, `--sheet-inset-bottom`, and MapLibre camera padding)
  - `src/components/hud/MapHudV2.tsx` (`[data-hud-zone]` containers for `search`, `filters`, `app`, `map-controls`, `dock`, `key`, `panel`, and temporary `rail-legacy`; mobile `<768px` `"⋯"` `Popover` for language & theme; `100dvh` + `env(safe-area-inset-*)`; live MapLibre `setPadding`/`easeTo` sync; omits `PriorityTicker`)
  - `tests/unit/uiVersion.test.ts` (6 unit tests for flag precedence, panel insets, and map padding)
  - `e2e/hud-v2.spec.ts` (flag persistence, mobile overflow popover, desktop panel map padding, and 4-viewport × EN/BN collision matrix)
- **Files modified:**
  - `src/components/MapShell.tsx` (switches between unchanged v1 HUD and `MapHudV2` via `useMapUiVersion()`, passes `uiVersion` to `MapProvider`, sets `data-ui-version`)
  - `src/components/map/MapContext.tsx` (added `uiVersion` + `useMapUiVersionContext()`)
  - `src/components/map/hooks/useDistrictInteractions.ts` & `src/components/map/hooks/useFoodPinsSync.ts` (use v2 left/bottom panel padding when `uiVersion === 'v2'`; v1 unchanged)
  - `src/components/hud/TopSearchBar.tsx`, `src/components/map/FoodFilterBar.tsx`, `src/components/map/MapControls.tsx`, `src/components/map/MapLegend.tsx`, `src/components/hud/LeftLayerRail.tsx` (added optional `layout?: 'v1' | 'v2'` prop defaulting to `'v1'` so v2 mounts them cleanly inside zones without restyling or altering v1)
  - `src/i18n/map.ts` (added bilingual labels for mobile overflow menu: `hud.moreOptions`, `hud.languageLabel`, `hud.themeLabel`, `hud.themeLight`, `hud.themeDark`)
  - `e2e/map-smoke.spec.ts` (parameterized full smoke suite to run for both `?ui=v1` and `?ui=v2`)
- **Verify result:** Typecheck (`tsc --noEmit`: 0 errors), ESLint (0 errors / 4 pre-existing warnings), unit tests (**223/223 pass** across 11 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed), and Playwright e2e (**17/17 pass**: 7 v1 smoke + 7 v2 smoke + 3 v2 flag/padding/collision tests) all **PASSED**.
- **Manual check:** Captured and visually inspected `?ui=v1` and `?ui=v2` screenshots at `375×812`, `768×1024`, `1024×768`, and `1440×900` — `?ui=v1` is pixel-identical to before; `?ui=v2` places `filters` inline between `search` and `app` at `≥1024px` and stacked below `search` at `<1024px`, moves language/theme into `"⋯"` `Popover` at `<768px`, and renders every zone with zero collisions.

### Chunk 8 — Lens dock and Layers menu (v2 only)
- **Files added:**
  - `src/components/hud/LensDock.tsx` (labelled Map / Food / News lens switcher built on `SegmentedControl` with lens hues, neutral ink for Map, `fullWidth` on `<768px`, icons-only `compact` mode on height `<500px`, wired to `setLens` + popover dismiss)
  - `src/components/hud/LayersMenu.tsx` (`IconButton` "Layers" anchored at the top of `map-controls` opening a `Popover` with Alerts `Switch` + `formatNumber` active count and Place names `Auto` / `Off`; zero disabled or "Coming soon" rows)
- **Files modified:**
  - `src/components/hud/MapHudV2.tsx` (removed `LeftLayerRail` and temporary `rail-legacy` from v2; wired `LensDock` into `dock` and `LayersMenu` into `map-controls`; cross-dismisses popovers on lens switch; replaced `-translate-x-1/2` dock centering with a flex-centered bottom container spanning `--panel-inset-left` to `right: 0`; cleared mobile OSM/CARTO attribution below dock; aligned app-zone CSS custom property names with `globals.css`)
  - `src/components/hud/primitives/SegmentedControl.tsx` (added `fullWidth`, per-option `testId`, and `data-testid` forwarding)
  - `src/components/hud/primitives/Switch.tsx` (allowed `React.ReactNode` labels for icon + text + count pill inside a single 44px `role="switch"` target)
  - `src/components/hud/primitives/IconButton.tsx` (suppressed `.hud-tooltip-fine` while `aria-expanded="true"` so tooltips never bleed behind open popovers)
  - `src/i18n/map.ts` (added `hud.lensSwitcher` and `hud.auto`)
  - `e2e/map-smoke.spec.ts` (updated v2 smoke helpers to use `LensDock` and `LayersMenu`; v1 unchanged)
  - `e2e/hud-v2.spec.ts` (updated 4-viewport EN/BN collision matrix to verify `dock` presence and lens switching; added Chunk 8 test covering radiogroup arrow keys, Layers toggles, popover dismiss on lens switch, short-viewport icons-only mode, and mobile panel dock hiding)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 4 pre-existing warnings), unit tests (**223/223 pass**), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed), and Playwright e2e (**18/18 pass**: 7 v1 smoke + 7 v2 smoke + 4 v2 flag/padding/collision/Chunk 8 tests) all **PASSED**.
- **Manual check:** Visually verified `375×812` in BN (`মানচিত্র` / `খাবার` / `খবর` fit cleanly on one row above OSM/CARTO attribution; `স্তর` opens with `সতর্কতা ৮` and `স্থানের নাম` `স্বয়ংক্রিয়` / `বন্ধ`; no tooltip ghosting; zero overlaps) and `1440×900` in EN.

### Chunk 9 — Alerts: bell, escalation and outline styling (v2 only)
- **Files added:**
  - `src/config/dataStatus.ts` (`DATA_STATUS`, `getDataStatus`, `isSampleSource`, `isHiddenSource`, `canAlertsEscalate`; initialized from `BASELINE.md §5`: `food: 'live'`, `alerts/news/districtFacts: 'sample'`; dev/E2E-only `?alertsStatus=` fixture override)
  - `src/lib/alerts.ts` (`SEVERITY_RANK`, `SEVERITY_GLYPH`, `sortAlertsBySeverityAndRecency`, `getHighestAlertSeverity`, `formatAlertBadgeLabel`, `getEscalatedCriticalAlert`, `readDismissedAlertIds`, `dismissAlertId`)
  - `src/components/map/alertBadgeIcons.ts` (theme-aware HiDPI Canvas 2D severity badge icons: circle `!` Critical, diamond `▲` High, rounded square `i` Advisory; idempotently registered in `installMapLayers`)
  - `src/components/hud/AlertBell.tsx` (top-right `app` zone bell button with static count + highest-severity dot, popover sorted by severity then recency with glyph + word chips, "Sample data" badge when sample, row click enables alerts + `selectDistrict(slug, 'alert')`)
  - `src/components/hud/CriticalAlertBanner.tsx` (static dismissible single-line critical escalation banner under search, rendered only for `live` critical alerts, `sessionStorage` dismissal per alert ID, `aria-live="polite"`)
  - `tests/unit/alerts.test.ts` (6 unit tests covering `dataStatus`, severity ordering, non-colour glyphs + Bengali digits, live-only escalation, session dismissal, and v1/v2 layer specs)
- **Files modified:**
  - `src/components/map/layers/types.ts`, `districts.ts`, `priority.ts`, `src/components/map/installMapLayers.ts`, `src/components/map/BangladeshMap.tsx` (v2 replaces `districts-fill` and `priority-beacons-*` with `districts-alert-outline` [2.5px < z8, 3px >= z8, WCAG severity tokens, live-critical auto-outline] and `districts-alert-badge` [shape+glyph icon + localized count]; v1 unchanged)
  - `src/components/map/hooks/useDistrictInteractions.ts` (clicking `districts-alert-badge` turns alerts on and calls `selectDistrict(code, 'alert')`; removed `isStyleLoaded()` gate from `syncMapLayerState` effect so layer toggles never drop during concurrent `flyTo` tile loads)
  - `src/components/hud/LayersMenu.tsx` (shows "Sample data" tag when `alertsStatus === 'sample'` and omits Alerts row when `'hidden'`)
  - `src/components/hud/MapHudV2.tsx` (fetches alerts once, wires `AlertBell` into `app` zone and `CriticalAlertBanner` under search, cross-dismisses popovers)
  - `src/i18n/map.ts` (added `alerts.bannerDistricts`, `alerts.bannerDistrictSingular`, `alerts.bannerView`, `alerts.dismissBanner`)
  - `e2e/map-smoke.spec.ts` & `e2e/hud-v2.spec.ts` (updated v2 layer assertions and added Chunk 9 e2e test covering severity ordering, glyphs, sample tag, live-critical banner + session dismissal, and theme-switch resilience)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 4 pre-existing warnings), unit tests (**229/229 pass** across 12 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed), and Playwright e2e (**19/19 pass**: 7 v1 smoke + 7 v2 smoke + 5 v2 flag/padding/collision/Chunk 8/Chunk 9 tests) all **PASSED**.
- **Manual check:** Visually inspected light theme (`AlertBell` popover + outlines/badges), dark theme (live critical banner + glowing outlines/badges), and DevTools greyscale (`Emulation.setEmulatedVisionDeficiency: 'achromatopsia'`) — outlines are crisp in both themes and Critical (circle `!`), High (diamond `▲`), and Advisory (square `i`) remain immediately distinguishable in greyscale.

### Chunk 10 — Food lens: grouped filters, single-hue pins, contextual key (v2 only)
- **Files added:**
  - `src/lib/foodGroups.ts` (placed outside read-only `src/features/food/`; maps all 9 backend `FOOD_CATEGORIES` into 5 food groups, moves `<3%` `street_tea` [1.2% national / 2.8% Dhaka] and `other` [0%] under "More", provides OR group toggle/translation helpers, `resolveFoodStatusSlot` strict `error → stale → truncated → empty` priority, and `getTopFoodGroups`)
  - `src/components/map/icons.ts` (inline 24×24 SVG paths for the 5 food group glyphs drawn synchronously as MapLibre SDF images + theme-aware video play badge, registered idempotently via `registerFoodMapIcons` inside `installMapLayers`)
  - `src/components/hud/FoodFilterStripV2.tsx` (single-row v2 filter strip: `Food · {count}`, `All`, primary group chips, non-clipped `More ▾` popover with all 9 synced category checkboxes + v0.4 sort/list controls, `Video reviews`, localized `{district} ✕`, horizontal scroll + edge fade, and single status slot)
  - `src/components/hud/MapKeyV2.tsx` (contextual Map key hidden on plain map, collapsed pill by default, expanded shows only active Food [pin, cluster, video badge, 5 SVG group glyphs + OSM/Overture/Wikimedia credits] and/or Alerts [3 shape+glyph severities])
  - `tests/unit/foodGroups.test.ts` (5 unit tests for group→category translation, `<3%` rule, OR toggle + More sync, single-slot status priority, and v1/v2 food layer specs)
- **Files modified:**
  - `src/store/useMapStore.ts` (added `setFoodCategories` and `foodDistrictPcode` / `setFoodDistrictPcode` so v2 district clicks never silently filter Food)
  - `src/components/map/layers/food.ts` (v2 uses single Food lens hue `#047857`/`#34d399`, 1.5px white stroke, z13+ SDF group glyphs, top-right video play badge, 1.3× selected pin + selection ring/halo, 3-step lens-hue clusters; v1 unchanged)
  - `src/components/map/installMapLayers.ts` (registers Food SDF + video play icons on `style.load`/theme switch; switched `installMapLayers` guard from `isStyleLoaded()` to `getStyle()` so icons/layers install immediately on `style.load` rather than waiting for tile `idle`)
  - `src/components/map/hooks/useDistrictInteractions.ts` & `src/components/map/hooks/useFoodPinsSync.ts` (10px hit tolerance query box for v2 food pins/clusters; v2 food API scopes to `foodDistrictPcode`)
  - `src/components/hud/MapHudV2.tsx` (replaced legacy `FoodFilterBar` & `MapLegend` with `FoodFilterStripV2` & `MapKeyV2`)
  - `src/i18n/map.ts` (added `food.group.other`, `food.moreCategoriesHeading`, `food.key.*`)
  - `e2e/hud-v2.spec.ts` (added Chunk 10 e2e test verifying group/More checkbox sync, single status slot, contextual key, district chip, and food layers/icons surviving a theme switch)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 4 pre-existing warnings), unit tests (**234/234 pass** across 13 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed), and Playwright e2e (**20/20 pass**) all **PASSED**.
- **Manual check:** Visually inspected `1440×900` (light EN + dark EN with `More ▾` open + expanded `Map key`) and `375×812` (light BN) — filter strip fits one row at `≥1024px`, `Street food & tea` + `Video reviews` + `Dhaka ✕` filter cleanly, contextual key shows Food only with all 5 SVG glyphs, zero overlaps.

### Chunk 11 — District and place panels: content (v2 only)
- **Files added:**
  - `src/lib/panelHelpers.ts` (`isPresentValue`, `filterPresentAdminFacts`, `formatPlaceBreadcrumb`, `buildGeoDirectionsUri`, `formatCoordinates`, `hasDismissedFirstRunHint`, `markFirstRunHintDismissed`)
  - `src/components/drawer/DistrictPanelV2.tsx` (context-aware 4-tab district panel `Overview | Alerts | News | Food` driven by `selection` + `panel` state; bilingual primary/secondary header; clickable summary chips omitting hidden sources & tagging sample ones; sanitized Overview facts with zero `N/A` or empty headings; glyph+word Alerts; live Food summary with top-3 groups + `Show food in {district}` primary CTA; skeleton loading with SR text `Loading {district}…`)
  - `src/components/drawer/PlacePanelV2.tsx` (hero photo with Wikimedia credit or group SVG placeholder; title + group chip + `upazila · district` breadcrumb; Share [Web Share API + clipboard fallback + toast], Directions [`geo:` on touch, Copy coordinates elsewhere — no Google Maps links], More nearby; collapsible details accordion for hours/phone/website via `safeHttpUrl`; preserves v0.3 guest reviews, v0.4 `view_count` badge & view beacon, `youtube-nocookie.com` embeds, and ODbL/OSM attribution; skeleton loading)
  - `src/components/hud/FirstRunHint.tsx` (dismissible chip above the dock on plain map, hidden forever via `localStorage` on dismiss or first district open)
  - `tests/unit/panels.test.ts` (4 unit tests verifying `N/A`/`undefined` sanitization across all 64 districts in EN & BN, breadcrumb formatting, `geo:` URI + hint persistence, and v2 selected-district `0.10` fill tint + `2.5px` ring)
- **Files modified:**
  - `src/components/map/MapContext.tsx`, `src/components/map/layers/districts.ts`, `src/components/map/installMapLayers.ts`, `src/components/map/hooks/useDistrictInteractions.ts` (exposed `fitDistrictBounds` via `MapContext`; added v2 `districts-selected-fill` 0.10 tint + 2.5px selection ring; enforced v2 tap rule where tapping a district opens `DistrictPanelV2` without filtering Food)
  - `src/components/hud/MapHudV2.tsx` (mounted `DistrictPanelV2`, `PlacePanelV2`, and `FirstRunHint` inside v2 HUD; v1 drawers untouched)
  - `src/i18n/map.ts` (added `hud.dismissHint`, `panel.summary.*`, `panel.food.*`, `place.detailsAccordion`, `place.coordsCopied`, `place.linkCopied`)
  - `e2e/hud-v2.spec.ts` (added Chunk 11 e2e test verifying first-run hint + persistence, plain-map → Overview, bell → Alerts, Food lens + tap → Food without filtering, and `Show food in Dhaka` setting lens/filter/bounds)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 4 pre-existing warnings), unit tests (**238/238 pass** across 14 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed), and Playwright e2e (**21/21 pass**) all **PASSED**.
- **Manual check:** Audited 5 districts of varying data completeness (`dhaka`, `sylhet`, `khulna`, `bandarban`, `panchagarh`) in both EN and BN — zero `N/A`, zero `undefined`, zero raw `BDxxxx` codes, zero empty section headings; visually inspected Dhaka EN (Overview & Food tabs) and Bandarban BN (Overview).

### Chunk 12 — Responsive panel, mobile sheet, focus and Escape (v2 only)
- **Files added:**
  - `src/lib/mapSheet.ts` (`effectiveSheetDetent`, `sheetHeightDvh`, `nextSheetDetent`, `isSheetExpandAction`, `snapDetentFromDrag`, `resolveEscapeAction`)
  - `src/hooks/useMapKeyboard.ts` (single page-level `keydown` Escape listener for v2 enforcing `popover → search → panel` order; never changes lens)
  - `src/components/hud/MapPanel.tsx` (desktop `>=1024px` 400px / `768–1023px` 360px non-modal left column docked below search; mobile `<768px` bottom sheet with `peek 30dvh` / `half 60dvh` / `full 92dvh` capped at `half` when height `<500px`; WCAG 2.5.7 clickable/keyboardable handle button "Expand"/"Collapse" + pointer drag snap; modal `role="dialog" aria-modal="true"` + focus trap + backdrop only at `full`; focuses `#map-panel-heading` (`tabIndex=-1`) on open and restores focus to opener or search input on close)
  - `tests/unit/mapSheet.test.ts` (4 unit tests covering detent cycling, short-viewport half cap, drag snap thresholds, and unified Escape priority)
- **Files modified:**
  - `src/app/globals.css` (added WCAG 2.4.11 `scroll-padding-top: 84px; scroll-padding-bottom: 96px;` on `html`)
  - `src/i18n/map.ts` (added bilingual `panel.sheet.expand` and `panel.sheet.collapse`)
  - `src/store/useMapStore.ts` (`closePanel` and `closeFoodPin` reset `panel.detent` to `'peek'`)
  - `src/components/MapShell.tsx` (gated legacy `window` Escape listener with `if (isV2) return;` so v1 keeps its own while v2 uses `useMapKeyboard`)
  - `src/components/hud/primitives/Popover.tsx` (added optional `disableEscapeKey?: boolean` so v2 popovers delegate Escape strictly to `useMapKeyboard`)
  - `src/components/hud/AlertBell.tsx`, `src/components/hud/LayersMenu.tsx`, `src/components/hud/FoodFilterStripV2.tsx` (pass `disableEscapeKey` to `<Popover>`)
  - `src/components/hud/TopSearchBar.tsx` (in v2: reports dropdown state via `onDropdownOpenChange`, registers `registerCloseSearch`, skips local Escape handler, and exposes `data-testid="search-results-dropdown"`)
  - `src/components/drawer/DistrictPanelV2.tsx` & `src/components/drawer/PlacePanelV2.tsx` (removed temporary right-side `<aside>` wrappers to render inside `MapPanel`; added `id={headingId} tabIndex={-1}` on `<h2>` headings and `scroll-py-4` on scroll bodies)
  - `src/components/hud/MapHudV2.tsx` (mounted `DistrictPanelV2` & `PlacePanelV2` synchronously inside `MapPanel`; added `z-20` on `map-hud-v2` root so mobile sheets stack cleanly above MapLibre's attribution control; measures `topBarRef` bottom via `ResizeObserver`; wires `useMapKeyboard`; sets `inert = isSheetFullModal` on background HUD & map canvas host; hides `map-controls` at mobile `half`/`full` and hides `MapKeyV2` on mobile while sheet is open)
  - `e2e/hud-v2.spec.ts` (added Chunk 12 e2e test verifying desktop 400px left column, `#map-panel-heading` focus, Escape priority `popover → search → panel`, focus return to search input, panel-open collision matrix across all 4 viewports, mobile detent cycling by button & Enter/Space, modal dialog at full, and landscape `667×375` half cap)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 4 pre-existing warnings), unit tests (**242/242 pass** across 15 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed), and Playwright e2e (**22/22 pass**: 7 v1 smoke + 7 v2 smoke + 8 v2 HUD tests) all **PASSED**.
- **Manual check:** Visually inspected `1440×900` (400px left column under search, Dhaka centered in visible right canvas, `role="complementary"`, `aria-labelledby="map-panel-heading"`, `headingText="Dhaka"`, `activeElementId="map-panel-heading"`), `390×844` mobile portrait (`peek` with map & controls cleanly above sheet and `half` with controls hidden, zero attribution bleed), and `667×375` mobile landscape (sheet capped at `half`, top bar & Dhaka visible above).

### Chunk 13 — Unified, accessible search (v2 only)
- **Files added:**
  - `src/lib/searchIndex.ts` (`normalizeSearchText` with NFC + ZWJ/ZWNJ stripping + Latin case-folding; `searchDistricts` covering all 64 districts in EN & BN; `searchFoodPins` against loaded map pins; `searchNews`; `buildSearchGroups` max 4 per section ordered by active lens; `searchOptionId` and `nextActiveIndex`)
  - `src/components/hud/SearchComboboxV2.tsx` (WAI-ARIA 1.2 combobox with `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`, `role="listbox"`, `role="group"` sections labeled via `aria-labelledby`, `role="option"` items, `ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`, Escape via `useMapKeyboard`, debounced polite live-region announcements, `Sample data` badge on sample news, plain empty state and food-unavailable note)
  - `tests/unit/search.test.ts` (8 unit tests covering NFC/ZWJ/ZWNJ normalisation, `"ঢাকা"` / `"dhaka"` ranking, all 64 districts in both EN & BN, food & news matching, lens group ordering, combobox keyboard index stepping, and `selectStory` opening the story district on News)
- **Files modified:**
  - `src/services/dataService.ts` (added `getSearchableNews()` returning loaded `newsClusters`)
  - `src/store/useMapStore.ts` (extended `selectStory(id, source, districtSlug)` so selecting a headline from search opens its district panel on News; `setLens` also clears `isDrawerOpen` when clearing place/story selection)
  - `src/i18n/map.ts` (added bilingual `search.inputLabel`, `search.listLabel`, `search.resultsOne`, `search.resultsMany`, `search.noResults`, `search.foodUnavailable`)
  - `src/components/hud/MapHudV2.tsx` (mounted `SearchComboboxV2` in v2 `search` zone; removed v2 mount of `TopSearchBar`, leaving v1 `TopSearchBar.tsx` completely unchanged)
  - `e2e/hud-v2.spec.ts` (added Chunk 13 e2e test verifying WAI-ARIA combobox roles/attributes, live-region count, lens placeholders, `"ঢাকা"` & `"dhaka"` district lookup, cross-group lens ordering with `Sample data`, `ArrowDown`/`Home`/`End`/`Enter` selection of district, place & news story, plain empty state, and food-error notice)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 4 pre-existing warnings), unit tests (**250/250 pass** across 16 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed), and Playwright e2e (**23/23 pass**: 7 v1 smoke + 7 v2 smoke + 9 v2 HUD/panel/search tests) all **PASSED**.
- **Manual check:** Inspected combobox accessibility metadata and screenshots on `1440×900` (`?ui=v2`) in both EN (`sylhet` showing grouped `Districts`, `Food spots`, `News · Sample data`, `aria-activedescendant`, and polite live-region `"3 results"`) and BN (`ঢাকা` showing `জেলা -> ঢাকা / Dhaka` and `"১টি ফলাফল"`).

### Chunk 14 — URL state, back button and sharing (v2 only)
- **Files added:**
  - `src/lib/mapUrlState.ts` (`parseV2UrlState`, `encodeFoodFiltersForUrl`, `serializeV2UrlSearch`, `buildV2PlaceShareUrl` for `lens`, `d`, `place`, `story`, `s`, `g`, `c`, `v=1`, `fd`, `ll` to 4 decimals, `z` to 2 decimals; ignores invalid values; preserves unrelated params like `ui`; never reads/writes theme or language)
  - `src/lib/mapHistory.ts` (`hydrateV2FromLocation`, `applyParsedV2UrlToStore`, `requestCloseV2Panel`, `buildCurrentV2RelativeUrl`, `runWithPopstateLock`)
  - `src/hooks/useMapUrlSync.ts` (two-way URL & history synchronization: `pushState` when opening/switching a selection, `replaceState` on lens/filter/section changes and 500ms-debounced `moveend` viewport updates, `popstate` listener restoring panel/lens/filters/camera without remounting MapLibre)
  - `tests/unit/mapUrlState.test.ts` (4 unit tests covering SPEC §2.9 deep links, invalid param suppression, `theme`/`lang` exclusion, group/category round-trips, and canonical Share URLs)
- **Files modified:**
  - `src/components/MapShell.tsx` (hydrates v2 URL state via `hydrateV2FromLocation()` in `useLayoutEffect` before first paint; gates v1 deep-link/URL sync to `!isV2`; skips one-shot geolocation for v2 deep links)
  - `src/components/map/BangladeshMap.tsx` (initializes MapLibre `center`/`zoom` directly from v2 `ll`/`z` URL params when present without calling `flyToDistrict` over an explicit deep link)
  - `src/components/map/hooks/useDistrictInteractions.ts` (skips legacy v1 `getFoodDeepLink` `replaceState` when `uiVersion === 'v2'`)
  - `src/components/hud/MapHudV2.tsx`, `src/components/drawer/DistrictPanelV2.tsx`, `src/components/drawer/PlacePanelV2.tsx` (wires `useMapUrlSync`, routes all v2 panel close actions through `requestCloseV2Panel()`, and updates `PlacePanelV2` Share to use canonical `buildV2PlaceShareUrl`)
  - `e2e/hud-v2.spec.ts` (parameterized `waitForMapReady` probe coordinate and added Chunk 14 e2e test verifying place deep links, canonical Share URL without theme/lang, `/home → / → open district → Back → / → Back → /home`, reload filter persistence, and invalid param fallback)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 3 pre-existing warnings), unit tests (**254/254 pass** across 17 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed), and Playwright e2e (**24/24 pass**: 7 v1 smoke + 7 v2 smoke + 10 v2 HUD/panel/search/URL tests) all **PASSED**.
- **Manual check:** Verified `/home → /?ui=v2 → open district → Back` closes the panel while staying on `/` and second `Back` navigates back to `/home` inside Chromium E2E trace without remounting the map canvas.

### Chunk 15 — QA and cutover to v2
- **Files added:**
  - `e2e/qa-v2.spec.ts` (SPEC §2.11 QA suite: unobstructed canvas coverage `>= 90%` at `1440×900` and `>= 85%` at `390×844`; `@axe-core/playwright` 0 serious/critical violations across 4 core states; 5-viewport × EN/BN × light/dark × closed/panel 40-cell collision matrix capturing screenshots in `docs/map-ui-v2/qa/`; SPEC §2.11 task flow tests)
  - `docs/map-ui-v2/RELEASE.md` (user-facing changelog, §2.11 QA & JS payload results, known issues/PO decisions, `?ui=v1` and `NEXT_PUBLIC_MAP_UI_V2=0` rollback plan)
  - `docs/map-ui-v2/qa/*.png` (40 rendered QA matrix screenshots across `375×812`, `390×844`, `768×1024`, `1024×768`, `1440×900` × EN/BN × light/dark × closed/panel)
- **Files modified:**
  - `package.json`, `bun.lock` (added `@axe-core/playwright` devDependency)
  - `src/hooks/useMapUiVersion.ts` & `tests/unit/uiVersion.test.ts` (flipped default UI version from `'v1'` to `'v2'` while retaining `?ui=v1` session rollback and `NEXT_PUBLIC_MAP_UI_V2=0` env rollback)
  - `src/components/hud/MapHudV2.tsx`, `src/components/drawer/DistrictPanelV2.tsx`, `src/components/drawer/PlacePanelV2.tsx` (lazy-loaded `FoodFilterStripV2`, `FoodRankedList`, `DistrictPanelV2`, `PlacePanelV2` keeping `/` client JS `-0.91%` smaller than `/?ui=v1`; fixed WCAG 2.5.3 `label-content-name-mismatch` on `language-toggle`; tightened mobile dock & tooltip alignment)
  - `src/components/map/MapControls.tsx`, `src/components/hud/FirstRunHint.tsx`, `src/components/hud/primitives/IconButton.tsx`, `src/components/hud/primitives/SegmentedControl.tsx`, `src/app/globals.css` (mobile `390×844` canvas clearance `>= 85%`; `bottom-end` tooltip side & `:focus-visible` tooltip trigger)
  - `e2e/hud-v2.spec.ts` (updated flag-default test for v2 default + v1 rollback)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 3 pre-existing warnings), unit tests (**254/254 pass** across 17 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed; `/` initial JS `2,466.8 KB` vs `2,489.5 KB` on `/?ui=v1`), and Playwright e2e (**28/28 pass**: 10 `hud-v2` + 7 v1 `map-smoke` + 7 v2 `map-smoke` + 4 `qa-v2` with 0 axe violations and 0 collisions) all **PASSED**.
- **Manual check:** Completed full keyboard-only pass (`Tab` traversal across all HUD controls, combobox Search -> `Dhaka` -> `#map-panel-heading` focus -> `Escape` returns to `search-input` -> `ArrowRight` dock switch) and full mobile `390×844` BN dark pass (`মানচিত্র | খাবার | খবর` dock, overflow popover, 0 overlaps).

### Chunk 16 — Remove v1
- **Files deleted:**
  - `src/components/hud/LeftLayerRail.tsx`, `src/components/hud/PriorityTicker.tsx`, `src/components/hud/TopSearchBar.tsx`, `src/components/map/FoodFilterBar.tsx`, `src/components/map/MapLegend.tsx`, `src/components/drawer/DistrictDrawer.tsx`, `src/components/drawer/FoodPinDrawer.tsx`, `src/components/drawer/PriorityTab.tsx`, `src/components/drawer/CivicInfoTab.tsx`, `src/hooks/useMapUiVersion.ts`, `tests/unit/uiVersion.test.ts`
- **Files added:**
  - `tests/unit/mapPadding.test.ts` (retained panel inset and map padding unit tests)
- **Files modified:**
  - `eslint.config.mjs` (removed temporary `DistrictDrawer.tsx` `react-hooks/set-state-in-effect` override)
  - `src/store/useMapStore.ts`, `src/types/index.ts`, `src/lib/mapHistory.ts`, `src/lib/mapUrlState.ts` (removed `activeLayers`, `deriveActiveLayers`, `toggleLayer`, `enableLayer`, `openDrawer`, `closeDrawer`, `isDrawerOpen`, `drawerActiveTab`, `setDrawerActiveTab`, `MapLayerType`, `MapLayerConfig`, and `?ui=` handling while preserving legacy deep-link param parsing)
  - `src/components/MapShell.tsx`, `src/components/map/MapContext.tsx`, `src/components/map/MapControls.tsx`, `src/components/map/BangladeshMap.tsx`, `src/components/map/installMapLayers.ts`, `src/components/map/layers/{types,districts,priority,food,labels,news,index}.ts`, `src/components/map/hooks/{useDistrictInteractions,useFoodPinsSync,useNewsPinsSync}.ts` (removed v1 shell branch, `uiVersion` conditionals, `districts-fill`, `priority-beacons-*`, 9-colour food pins, `food-pois-video-ring`, and amber selection ring; bound layer specs directly to `lens` and `overlays`)
  - `src/components/hud/{MapHudV2,NationalNewsBanner,index}.ts*`, `src/components/drawer/{DistrictPanelV2,index}.ts*`, `src/components/map/{FoodRankedList,NewsTimeBar,index}.ts*`, `src/i18n/map.ts` (migrated remaining selectors to `lens`/`overlays`/`panel.open` and cleaned unused v1 i18n keys)
  - `tests/unit/{alerts,foodGroups,panels,mapStore,mapUrlState,search}.test.ts`, `e2e/{map-smoke,hud-v2}.spec.ts` (removed v1 test cases and `?ui=` parametrization)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 3 pre-existing warnings), unit tests (**251/251 pass** across 17 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed; 8 initial HTML script chunks = `563.4 KB`), and Playwright e2e (**20/20 pass** across `hud-v2.spec.ts`, `map-smoke.spec.ts`, and `qa-v2.spec.ts`) all **PASSED**.

### Chunk 17 — Overlay registry and analytics
- **Files added:**
  - `src/features/map/registry.ts` (declarative `MAP_REGISTRY` with `map`, `news`, `alerts`, `labels`, `food`, plus hidden future entries `travel` and `weather`; selectors `getVisibleLenses`, `getVisibleOverlays`, `getVisiblePanelSections`, `getActiveKeyEntries`, and `buildLayersFromRegistry`)
  - `src/lib/analytics.ts` (strictly typed `track(event, props)` helper with PII/free-text property allowlisting, `subscribeAnalytics`, and `window.aparajeyoAnalytics` / `window.gtag` forwarding)
  - `tests/unit/registry.test.ts` (unit tests for `hidden` filtering across dock/layers/key/panel/layers, declarative dock extension, and all 9 privacy-safe analytics events + store tracking)
- **Files modified:**
  - `src/config/dataStatus.ts` & `src/i18n/map.ts` (added `travel: 'hidden'` and `weather: 'hidden'` status keys and bilingual labels `lens.travel` / `lens.weather`)
  - `src/components/map/layers/index.ts`, `src/components/hud/LensDock.tsx`, `src/components/hud/LayersMenu.tsx`, `src/components/hud/MapKeyV2.tsx`, `src/components/drawer/DistrictPanelV2.tsx` (wired MapLibre layer assembly, dock segments, overlay toggles, contextual key, and district panel sections to `MAP_REGISTRY`)
  - `src/store/useMapStore.ts`, `src/components/hud/MapHudV2.tsx`, `src/components/hud/SearchComboboxV2.tsx`, `src/components/hud/CriticalAlertBanner.tsx` (wired all 9 analytics events: `ui_version`, `lens_changed`, `overlay_toggled`, `district_opened`, `place_opened`, `search_selected`, `sheet_detent_changed`, `alert_banner_shown`, `alert_banner_clicked`)
  - `e2e/hud-v2.spec.ts` (added Chunk 17 e2e test asserting `travel`/`weather` never render and analytics captures clean payloads with zero PII/free-text queries)
- **Verify result:** Typecheck (0 errors), ESLint (0 errors / 3 pre-existing warnings), unit tests (**255/255 pass** across 18 files), production build (`NEXT_PUBLIC_E2E=1 bun run build`: passed), and Playwright e2e (**21/21 pass** across `hud-v2.spec.ts`, `map-smoke.spec.ts`, and `qa-v2.spec.ts`) all **PASSED**.

---

## Decisions

1. **ESLint green baseline (Chunk 0):** Ignored generated MapLibre worker bundles (`public/maplibre/**`) in `eslint.config.mjs` (removing 1,191 vendor warnings) and temporarily downgraded the single pre-existing `react-hooks/set-state-in-effect` error on `src/components/drawer/DistrictDrawer.tsx:42` to `warn` so `bun run verify` starts green without modifying `DistrictDrawer.tsx` logic in Chunk 0.
2. **Unit test syntax (Chunk 0):** Root `tests/unit/*.test.ts` uses `node:test` + `node:assert/strict` (typed by existing `@types/node` and executed by `bun test tests/unit`) so `tsc --noEmit` stays green without adding `@types/bun`.
3. **Playwright webServer (Chunk 0):** Runs `node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3100` directly (rather than `bunx`) so Windows process teardown is clean and never collides with a dev server on port 3000.
4. **Legacy rail mutual exclusivity (Chunk 3):** `toggleLayer('food')` and `toggleLayer('news')` now map onto the exclusive `lens` (`'food'` vs `'news'`), so turning Food on while News is active intentionally switches News off (and vice versa).
5. **Preference hydration (Chunk 3):** `theme` initializes from `ab.theme` (SSR-safe; `/home` uses `homeTheme` so there is no hydration mismatch) and `MapShell` invokes `hydratePreferences()` in `useLayoutEffect` so both `ab.theme` and `ab.lang` hydrate cleanly before first paint without breaking `/home` SSR.
6. **WCAG 2.2 AA token contrast adjustments (Chunk 6):** Three non-text tokens were darkened/strengthened to clear the `>= 3:1` WCAG 2.2 AA threshold on Carto Positron (`#f2f2f2`) and Dark Matter (`#262626`):
   - Light `alertHigh`: `#d97706` (2.85:1 on `#f2f2f2`) → `#b45309` (4.45:1 on `#f2f2f2`, 5.02:1 on white).
   - Light `districtBorder`: `slate-400@70%` (1.71:1 on `#f2f2f2`) → `rgba(71, 85, 105, 0.8)` (`#475569` @ 80%).
   - Dark `districtBorder`: `slate-500@70%` (2.6:1 on `#262626`) → `rgba(148, 163, 184, 0.75)` (`#94a3b8` @ 75%).
7. **Zero-dependency WAI-ARIA primitives (Chunk 6):** Implemented `HudSurface`, `IconButton`, `Chip`, `SegmentedControl`, `Popover`, and `Switch` directly with WAI-ARIA patterns and keyboard helpers rather than adding a new component library dependency.
8. **Optional `layout="v2"` prop for temporary mounts (Chunk 7):** Added an optional `layout?: 'v1' | 'v2'` prop (default `'v1'`) to `TopSearchBar`, `FoodFilterBar`, `MapControls`, `MapLegend`, and `LeftLayerRail` so `MapHudV2` positions them inside `[data-hud-zone]` containers (and avoids duplicate language/theme `data-testid`s) without restyling them or changing v1 markup.
9. **Map key stacking on `<1024px` (Chunk 7):** On `<1024px` (and `1024–1279px` when a panel is open), `[data-hud-zone="key"]` sits above the bottom dock row (`bottom: calc(var(--sheet-inset-bottom) + 76px)`) so the collapsed/expanded key and bottom-centre dock can never intersect at `768×1024` or `1024×768`.
10. **Mobile attribution clearance & flex-centered dock (Chunk 8):** Wrapped `[data-hud-zone="dock"]` in a `pointer-events-none` flex-centered bottom row spanning `--panel-inset-left` to `right: 0` (eliminating `-translate-x-1/2` transition glitches across the 768px breakpoint) and positioned the mobile dock at `bottom: 32px` (with `map-controls` & `key` at `96px`) so MapLibre's bottom-right OSM/CARTO attribution never overlaps the dock on narrow screens.
11. **Data source status defaults (Chunk 9):** Initialized `src/config/dataStatus.ts` with `food: 'live'` and `alerts`/`news`/`districtFacts: 'sample'` matching `BASELINE.md §5`. Sample sources display a "Sample data" badge and never escalate; live-critical escalation is tested via a dev/E2E-gated `?alertsStatus=live` fixture override (`NODE_ENV !== 'production' || NEXT_PUBLIC_E2E === '1'`).
12. **Canvas 2D severity badges (Chunk 9):** Rendered v2 `districts-alert-badge` icons via HiDPI Canvas 2D (`alert-badge-{severity}-{theme}`: circle `!`, diamond `▲`, rounded square `i`) registered idempotently in `installMapLayers` so glyphs never depend on Carto PBF font coverage for `U+25B2`, survive theme switches, and provide both shape and glyph differentiation in greyscale.
13. **Food group `< 3%` rule (Chunk 10):** Live production counts in `BASELINE.md §5` show `street_food + tea_stall` holds 1.2% national / 2.8% Dhaka (`< 3%`). Per Chunk 10's threshold rule, `street_tea` and `other` (0%) were moved under the `More ▾` Popover (with a one-click `Street food & tea` group toggle and individual checkboxes for all 9 backend categories), leaving `Restaurants`, `Sweets & desserts`, and `Cafés & fast food` as primary single-row chips.
14. **Zero-dependency mobile sheet (Chunk 12):** Implemented `MapPanel.tsx` directly using pointer events (`onPointerDown`/`Move`/`Up`) plus a WCAG 2.5.7 accessible detent toggle button ("Expand"/"Collapse") and native `inert` background handling rather than adding `vaul`, keeping the dependency footprint unchanged and ensuring full keyboard/non-drag parity.
15. **Standalone v2 combobox component (Chunk 13):** Implemented the v2 WAI-ARIA combobox in [SearchComboboxV2.tsx](file:///e:/blockchain/blockchain2/aparajeyo-bangla/src/components/hud/SearchComboboxV2.tsx) backed by pure indexing helpers in [searchIndex.ts](file:///e:/blockchain/blockchain2/aparajeyo-bangla/src/lib/searchIndex.ts) and wired it into `MapHudV2`, leaving legacy `TopSearchBar.tsx` completely untouched for v1 (`?ui=v1`). Note: `foodService` exposes viewport/district `GET /api/v1/pins` without a dedicated server-side search endpoint, so Food place search queries loaded `foodPins` synchronously without extra network requests.
16. **Native History API over Next.js Router for URL sync (Chunk 14):** Chose `window.history.pushState` / `replaceState` / `back` + `popstate` in `useMapUrlSync.ts` and `mapHistory.ts` instead of `router.replace`, keeping MapLibre's WebGL canvas mounted across panel opens, closes, lens switches, filter changes, and viewport pans with zero frame drops.
17. **Client code-splitting for v2 JS budget (Chunk 15):** Lazy-loaded `FoodFilterStripV2`, `FoodRankedList`, `DistrictPanelV2`, and `PlacePanelV2` via `next/dynamic` inside `MapHudV2` (with mount heading-focus handoff in the panels), reducing `/` decoded initial client JS from `2,709.5 KB` (+10.6% vs v1) down to `2,466.8 KB` (`-22.7 KB` / `-0.91%` vs `/?ui=v1`).

---

## Deviations

1. `docs/map-ui-v2/ORIGINAL_PROPOSAL.md` was not present in the workspace or sibling `Docs` repository, so Chunk 0 audited the findings referenced in Part 1 of the Map UI v2 review document directly against the live codebase.
2. `bun run build` requires network access for `next/font/google` (5 fonts), and `bun run test:e2e` requires network access for Carto basemap styles (`basemaps.cartocdn.com`).
3. **Chunk 10 read-only Food boundary:** Chunk 10's prompt suggested `src/features/food/groups.ts`; because `src/features/food/` is a strict read-only boundary, the food grouping helper was placed at `src/lib/foodGroups.ts` and imports only from `@/features/food`.

---

## Follow-ups

- **Open PO decisions (Part 4, needed before Chunk 9):**
  1. Positioning (consumer-first with safety escalation vs alerts on by default)
  2. Alert truth (`live` vs `sample` sources; currently all alerts/news/civic data in `src/data/mockData.ts` are mock)
  3. Mock data in production (tag News as "Sample data" or hide?)
  4. Food groups — live production counts show `street_food + tea_stall` is 1.2% national / 2.8% Dhaka (< 3% Chunk 10 threshold); confirm whether to keep as a primary chip or move under "More"
  5. Theme default (light-first vs OS preference)
  6. Desktop panel side (left under search vs right)
  7. Bangla copy native-speaker review owner (by Chunk 5)
  8. `?ui=v1` rollback window before Chunk 16
- **Follow-ups: BN copy review (native-speaker review before v2 launch):**
  - Draft Bangla strings added outside `SPEC.md §2.6`: `controls.*` (`জুম ইন`, `জুম আউট`, `মানচিত্র রিসেট করুন`, `লাইট থিম চালু করুন`, `ডার্ক থিম চালু করুন`), `alerts.listHeader` (`চলমান সতর্কতা`), `alertsTab.*` (`কোনো চলমান সতর্কতা নেই`), `overview.*` (`জেলা পরিচিতি`, `জরুরি যোগাযোগ নম্বর`, `প্রশাসনিক নোটিশ`, `প্রশাসনিক তথ্য`), `news.*` (`গণমাধ্যম:`, `সব গণমাধ্যম`, `মূল প্রতিবেদন পড়ুন`), `food.listToggle` (`তালিকা`), `food.sortGroupLabel` (`সাজানোর ধরন`), `place.unavailableTitle` (`খাবার সেবা অনুপলব্ধ`), and `reviews.*`.
- **Pre-existing warnings to clean up in later chunks:**
  - `DistrictDrawer.tsx:42` `react-hooks/set-state-in-effect` (remove temporary ESLint override once refactored/replaced in Chunk 11/16)
  - `PriorityTab.tsx:3` unused `ExternalLink` import
  - `BangladeshMap.tsx:1171` `react-hooks/exhaustive-deps` warning (address during Chunk 2 refactor)
  - Duplicate `document.documentElement` theme sync in `MapShell.tsx:81-82` and `BangladeshMap.tsx:1604-1605` (consolidate in Chunk 2/3)
- **Food Map v0.4 sort & ranked list:** Added in commit `bc6c15d` (`FoodRankedList.tsx`, sort chips in `FoodFilterBar.tsx`, `view_count` beacon in `FoodPinDrawer.tsx`); preserve v0.4 sorting, badges, and view beacon when building Chunk 10 (`Food lens redesign`) and Chunk 11 (`PlacePanel`).
