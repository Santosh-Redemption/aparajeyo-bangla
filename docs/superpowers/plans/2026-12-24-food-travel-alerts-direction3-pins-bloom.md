# Food, Travel & Alerts Direction 3 Pins & Animated Bloom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port the approved News Broadsheet Ink / Direction 3 Signal Hierarchy pin design, frosted clusters, adaptive neighbor sizing, co-located resting stacks/hubs, and animated top-layer Magnetic Hover-Peek / Magnetic Fan / Orbital Bloom / Soft Dim mechanics to the **Food (9 categories)**, **Travel (10 categories)**, and **Alerts (12 categories, 4 severities, 3 precisions)** map overlays while leaving Weather, drawers, ranked lists, and filter strips untouched.

**Architecture:** Extract shared O(N) spatial-grid grouping (`src/components/map/layers/pinGrouping.ts`) and Canvas 2D composite pin drawing primitives (`src/components/map/pinCanvasPrimitives.ts`) so Food, Travel, and Alerts each own a focused icon module (`foodIcons.ts`, `travelIcons.ts`, `alertIcons.ts`) and resting WebGL layer spec (`layers/food.ts`, `layers/travel.ts`, `layers/alerts.ts`) while sharing one domain-agnostic top-layer DOM Marker portal (`PinBloomOverlay.tsx`) reusing `newsBloomGeometry.ts` and `.news-bloom-*` CSS. Existing `NewsBloomOverlay.tsx` and `newsIcons.ts` remain untouched to prevent News regressions.

**Tech Stack:** Next.js 16 (App Router, React 19, TypeScript), MapLibre GL JS 6.x (`@maplibre/maplibre-gl-style-spec`), Zustand (`useMapStore`), Canvas 2D offscreen sprites (`pixelRatio: 2`), Bun test runner (`bun test tests/unit`), Playwright Chromium.

**Spec / Visual Reference:**
- Approved interactive mockup: `/home/bad/.gemini/antigravity/brain/cc86c409-2ad1-4d67-baad-8bbf5548b613/food_travel_alerts_pins_bloom_mock.html`
- Prior News architecture briefing: `/home/bad/.gemini/antigravity/brain/09e5e902-86c7-4fdf-b6c2-95b26018384d/news_overlay_full_briefing.md`
- Worktree / Branch: `/home/bad/Documents/Labs/Hackathon/.worktrees/aparajeyo-bangla-broadsheet-news-pins` (`feat/broadsheet-news-pins`)

## Global Constraints

- **Out of scope:** Weather layers (`src/components/map/layers/weather.ts`), drawers (`PlacePanelV2`, `TravelPlacePanelV2`, `AlertDetailDrawer`), ranked lists (`FoodRankedList`, `TravelRankedList`), and filter strips (`FoodFilterStripV2`, `TravelFilterStripV2`, `AlertsFilterStripV2`) MUST NOT be redesigned.
- **WCAG AA contrast:** All 9 Food, 10 Travel, and 4 Alert Severity print-ink fills MUST clear `>= 4.5:1` relative-luminance contrast against pure white `#ffffff` in both `'light'` and `'dark'` themes.
- **Zero double-counting:** Resting `colocated_count` totals, Supercluster `sumCount`, and store ranked lists (`foodPins`, `travelPins`, `alertsList`) must match exact raw counts.
- **XSS safety:** Zero `innerHTML` in tooltips or DOM bloom portals (`textContent` / React JSX only).
- **Motion & dismissal:** Full `@media (prefers-reduced-motion: reduce)` compliance, `Escape` key dismissal, outside-click dismissal, and zoom-out auto-dismiss.
- **Style-spec parity:** Both `'light'` and `'dark'` MapLibre styles must pass `@maplibre/maplibre-gl-style-spec` `validateStyleMin` with 0 errors and 0 warnings.
- **Travel co-rendering invariant:** `news-pins-*` layers stay strictly above `travel-pois-*` layers, and `news-pins-exact` single-pin `is_travel_alert === true` predicate stays intact.
- **Alert helper compatibility:** `computeNationalAlertCoordinates` and `mergeAlertsOverlayWithNational` in `src/lib/alerts.ts` remain backward-compatible so all existing `tests/unit/alerts.test.ts` assertions pass.
- **Do not touch News internals:** `src/components/map/newsIcons.ts` and `src/components/map/NewsBloomOverlay.tsx` stay untouched.

## Review Focus

1. **5,000-POI bbox performance:** Food and Travel `moveend` refetches up to 5,000 POIs; O(N²) grouping freezes pan/zoom — pinned in Task 1 (`groupColocatedPoints` + `computeAdaptiveDensityScales` 5,000-point test `< 150ms`).
2. **Viewport refetch & filter bloom invalidation + member-rep highlight:** Panning or toggling category/season/video/severity filters while a bloom is open must never leave an orphaned bloom Marker or lose the selected-pin halo inside a resting stack — pinned in Task 7 (`overlayBloomScopeKey` & `buildMemberRepMap` tests).
3. **Travel co-rendering & dual-bloom mutual exclusion:** Opening a Travel POI bloom while a co-rendered News travel alert bloom is open (or vice-versa) must close the other and never dim/hide `news-pins-*` when only Travel is active — pinned in Task 4 & Task 7.
4. **Null/unknown categories, severities, precisions, or non-finite coordinates:** Upstream API anomalies must normalize cleanly (`other` / `moderate` / `District-wide`), drop non-finite coordinates without throwing, and preserve idempotency when `prepareAdaptiveDensity*Features` runs twice — pinned in Tasks 2, 3, 4, and 5.
5. **Lazy Alert sprite registration without missing-image warnings:** `3 precisions × 12 categories × 4 severities = 144` alert sprite permutations must register on-demand for present features plus defaults on theme switch (`ensureAlertPinIconsForFeatures`) without blocking startup or firing MapLibre missing-image warnings — pinned in Task 2 & Task 5.

---

### File Structure Summary

**Created files:**
- `src/components/map/layers/pinGrouping.ts` — Shared O(N) spatial-grid co-location grouper, adaptive neighbor sizing, and member-to-representative ID map.
- `src/components/map/pinCanvasPrimitives.ts` — Shared Canvas 2D Direction 3 shapes (`Exact` teardrop, `District-wide` squircle, `National` diamond), street stack sprite, count pill, video pip, severity pip, cluster alert pip.
- `src/components/map/foodIcons.ts` — 9 Food `24×24` filled silhouettes, WCAG print-ink palettes, and idempotent MapLibre registration.
- `src/components/map/travelIcons.ts` — 10 Travel `24×24` filled silhouettes, WCAG print-ink palettes, and idempotent MapLibre registration.
- `src/components/map/alertIcons.ts` — 12 Alert `24×24` filled silhouettes, 4 CAP severity palettes, and lazy `ensureAlertPinIconsForFeatures` registration.
- `src/components/map/PinBloomOverlay.tsx` — Shared top-layer animated MapLibre DOM Marker portal (Magnetic Hover-Peek, `N=2` minimal fan, `N=3..6` Magnetic Fan + Soft Halo, `N>6` Orbital Bloom) for Food, Travel, and Alerts.
- `tests/unit/pinGrouping.test.ts` — Spatial grouping, 5,000-point benchmark, determinism, adaptive scale, and rep-map tests.
- `tests/unit/foodTravelAlertIcons.test.ts` — Icon completeness, fallback normalization, WCAG `>= 4.5:1` contrast, and lazy Alert icon registration tests.
- `tests/unit/overlayBloom.test.ts` — Food/Travel/Alerts layer models, idempotency, zero double-counting, Soft Dim, `validateStyleMin`, National hub consolidation, and `PinBloomOverlay` pure model adapter tests.

**Modified files:**
- `src/components/map/layers/types.ts` — Update `FOOD_CLUSTER_SOURCE_OPTIONS`, `TRAVEL_CLUSTER_SOURCE_OPTIONS`, `ALERT_PIN_SOURCE_OPTIONS`, and add bloom active IDs to `MapLayerContext`.
- `src/components/map/layers/food.ts` — 10-layer Direction 3 Food WebGL model + `prepareAdaptiveDensityFoodFeatures` + `buildFoodBloomGroups`.
- `src/components/map/layers/travel.ts` — 10-layer Direction 3 Travel WebGL model + `prepareAdaptiveDensityTravelFeatures` + `buildTravelBloomGroups`.
- `src/components/map/layers/alerts.ts` — 13-layer clustered Direction 3 Alerts WebGL model + `prepareAdaptiveDensityAlertFeatures` + `buildAlertBloomGroups`.
- `src/components/map/layers/index.ts` — Re-export `pinGrouping`.
- `src/app/globals.css` — Add `.pin-bloom-video-pip`, `.pin-bloom-sev-pip`, `.pin-bloom-hub-label` and reduced-motion rules alongside `.news-bloom-*`.
- `src/components/map/installMapLayers.ts` — Import `FOOD_LAYER_IDS` from `./layers`, prepare resting features, register Direction 3 icons, sync Soft Dim + exclusion filters.
- `src/components/map/hooks/useFoodPinsSync.ts` — Feed prepared resting features to `food-pois` while keeping store `foodPins` raw; sync `foodBloomGroupsRef` & rep map.
- `src/components/map/hooks/useTravelPinsSync.ts` — Same for `travel-pois` while keeping `travelPins` raw.
- `src/components/map/hooks/useAlertsSync.ts` — Same for `alert-pins` + lazy `ensureAlertPinIconsForFeatures` while keeping `alertsList` and district counts raw.
- `src/components/map/hooks/useDistrictInteractions.ts` — Route hit layers, hover-peek, click-to-bloom, `alert-clusters` zoom expansion, outside-click dismiss.
- `src/components/map/BangladeshMap.tsx` — Mount `<PinBloomOverlay />`, wire mutually exclusive overlay/News bloom state, `overlayBloomScopeKey`, zoom-out auto-dismiss, hub category actions.
- `src/lib/mapTooltip.ts`, `src/components/map/tooltip.ts`, `src/i18n/map.ts` — XSS-safe `renderOverlayGroupTooltip`, `renderAlertClusterTooltip`, EN/BN copy keys.
- `src/components/hud/MapKeyV2.tsx` — Direction 3 swatches, precision shapes, silhouettes, and frosted clusters for Food, Travel, and Alerts.
- `e2e/map-smoke.spec.ts` — Sync overlay layer ID assertions.
- `tests/unit/foodGroups.test.ts`, `tests/unit/travelUi.test.ts`, `tests/unit/tooltip.test.ts`, `tests/unit/registry.test.ts`, `tests/unit/newsTimeWindow.test.ts` — Update assertions referencing legacy layer IDs.

---

### Task 1: Shared O(N) Spatial Grouping & Canvas 2D Pin Primitives

**Files:**
- Create: `src/components/map/layers/pinGrouping.ts`
- Create: `src/components/map/pinCanvasPrimitives.ts`
- Test: `tests/unit/pinGrouping.test.ts`

**Interfaces:**
- Produces from `pinGrouping.ts`:
  - `export const EXACT_COLLISION_DEG = 0.0005;`
  - `export const NEIGHBOR_RADIUS_DEG = 0.012;`
  - `export const CLOSE_NEIGHBOR_DEG = 0.0035;`
  - `export const MAX_SPREAD_GROUP_SIZE = 6;`
  - `export const OVERLAY_BLOOM_DIM_OPACITY = 0.26;`
  - `export interface ColocatedGroup<T> { lng: number; lat: number; bucketKey: string; items: T[]; }`
  - `export function groupColocatedPoints<T>(items: readonly T[], getCoords: (item: T) => readonly [number, number] | null, getBucketKey: (item: T) => string, collisionDeg?: number): ColocatedGroup<T>[];`
  - `export function computeAdaptiveDensityScales(anchors: readonly (readonly [number, number])[], neighborRadiusDeg?: number, closeNeighborDeg?: number): number[];`
  - `export function buildMemberRepMap(features: readonly { id?: string | number; properties?: Record<string, unknown> }[]): Map<string, string>;`
- Produces from `pinCanvasPrimitives.ts`:
  - `export interface PinSilhouettePath { readonly d: string; readonly fillRule?: 'evenodd' | 'nonzero'; }`
  - `export interface PinSilhouette { readonly viewBox: '0 0 24 24'; readonly paths: readonly PinSilhouettePath[]; }`
  - `export type Direction3PinShape = 'Exact' | 'District-wide' | 'National';`
  - `export function drawDirection3Pin(opts: { shape: Direction3PinShape; fill: string; rim: string; silhouette: PinSilhouette; theme: Theme; halo?: boolean }): ImageData | null;`
  - `export function drawDirection3StreetStack(opts: { fill: string; rim: string; silhouette: PinSilhouette; theme: Theme }): ImageData | null;`
  - `export function drawDirection3CountPill(theme: Theme): ImageData | null;`
  - `export function drawDirection3VideoPip(theme: Theme): ImageData | null;`
  - `export function drawDirection3SeverityPip(glyph: '!' | '▲' | 'i', fill: string, rim: string): ImageData | null;`
  - `export function drawDirection3ClusterAlertPip(theme: Theme): ImageData | null;`

- [ ] **Step 1: Write failing unit tests in `tests/unit/pinGrouping.test.ts`**

Test assertions:
- Groups identical/near-identical coordinates (`<= 0.0005°`) inside matching `bucketKey`; keeps different `bucketKey` values separate.
- Drops items where `getCoords` returns `null` or non-finite `[lng, lat]` without throwing.
- `computeAdaptiveDensityScales` returns `1` (isolated), `0.86` (1 neighbor), `0.72` (2–3 neighbors), `0.58` (4+ neighbors or 1 close neighbor `<= 0.0035°`).
- `buildMemberRepMap` maps both representative ID and every ID in `colocated_member_ids` to the representative ID.
- Deterministic output across repeated runs on the same input.
- Performance assertion (Review Focus #1): generate 5,000 deterministic points across Bangladesh bbox; assert `groupColocatedPoints` + `computeAdaptiveDensityScales` completes in `< 150ms` and preserves total item count `=== 5000`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/pinGrouping.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `pinGrouping.ts` and `pinCanvasPrimitives.ts`**

- In `pinGrouping.ts`: use a spatial hash grid keyed by `${bucketKey}:${Math.floor(lng / cell)}:${Math.floor(lat / cell)}` checking only the 3×3 neighborhood cells (`cell = collisionDeg` for `groupColocatedPoints`, `cell = neighborRadiusDeg` for `computeAdaptiveDensityScales`) for true O(N) average performance. Compute group anchor as arithmetic mean `[sumLng / len, sumLat / len]`.
- In `pinCanvasPrimitives.ts`: mirror exact `pixelRatio: 2` dimensions from `newsIcons.ts` (`Exact` teardrop `88×100`, `District-wide` squircle `88×88`, `National` diamond `92×92`, street stack `88×88` with two shoulder peek discs, count pill `48×30`, video pip `28×28`, severity pip `30×30`, cluster alert pip `24×24`). Guard all DOM calls with `typeof document === 'undefined' || typeof Path2D === 'undefined'` returning `null`. Composite `silhouette.paths` with `p.fillRule ?? 'nonzero'` so `evenodd` cutouts stay transparent.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/pinGrouping.test.ts`
Expected: PASS (all assertions including 5,000-point `< 150ms`).

- [ ] **Step 5: Commit**

```bash
git add src/components/map/layers/pinGrouping.ts src/components/map/pinCanvasPrimitives.ts tests/unit/pinGrouping.test.ts
git commit -m "feat(map): add shared O(N) spatial grouping and Direction 3 canvas pin primitives"
```

---

### Task 2: Direction 3 Icon Modules for Food (9), Travel (10), and Alerts (12)

**Files:**
- Create: `src/components/map/foodIcons.ts`
- Create: `src/components/map/travelIcons.ts`
- Create: `src/components/map/alertIcons.ts`
- Test: `tests/unit/foodTravelAlertIcons.test.ts`

**Interfaces:**
- Consumes: `PinSilhouette`, `Direction3PinShape`, `drawDirection3Pin`, `drawDirection3StreetStack`, `drawDirection3CountPill`, `drawDirection3VideoPip`, `drawDirection3SeverityPip`, `drawDirection3ClusterAlertPip` from `./pinCanvasPrimitives`.
- Produces:
  - `foodIcons.ts`: `FOOD_CATEGORY_PIN_FILL`, `FOOD_CATEGORY_SILHOUETTES`, `resolveFoodCategory(cat)`, `getFoodPinImageId(cat, theme)`, `getFoodStreetStackImageId(cat, theme)`, `getFoodVideoPipImageId(theme)`, `getFoodCountPillImageId(theme)`, `registerFoodDirection3Icons(map, theme)`.
  - `travelIcons.ts`: `TRAVEL_CATEGORY_PIN_FILL`, `TRAVEL_CATEGORY_SILHOUETTES`, `resolveTravelCategory(cat)`, `getTravelPinImageId(cat, theme)`, `getTravelStreetStackImageId(cat, theme)`, `getTravelVideoPipImageId(theme)`, `getTravelCountPillImageId(theme)`, `registerTravelDirection3Icons(map, theme)`.
  - `alertIcons.ts`: `ALERT_SEVERITY_PIN_FILL`, `ALERT_CATEGORY_SILHOUETTES`, `ALERT_SEVERITY_META_V3`, `resolveAlertCategory(cat)`, `resolveAlertSeverity(sev)`, `resolveAlertPrecision(prec)`, `getAlertPinImageId(precision, category, severity, theme)`, `getAlertStreetStackImageId(category, severity, theme)`, `getAlertSeverityPipImageId(severity, theme)`, `getAlertCountPillImageId(theme)`, `getAlertClusterPipImageId(theme)`, `registerAlertBaseIcons(map, theme)`, `ensureAlertPinIconsForFeatures(map, features, theme)`.

**Exact Color & Icon Specs (copied verbatim from approved mockup):**
- **Food (9):**
  - `restaurant`: light `#c2410c`, dark `#d9480f` (fork & knife)
  - `street_food`: light `#b45309`, dark `#c25e0a` (steaming bowl + skewer)
  - `cafe`: light `#6d3b1a`, dark `#854d27` (coffee cup & saucer)
  - `tea_stall`: light `#047857`, dark `#04845f` (cha teapot / kettle)
  - `sweets_bakery`: light `#be185d`, dark `#db2777` (frosted cupcake)
  - `fast_food`: light `#b91c1c`, dark `#dc2626` (burger with sesame cutout)
  - `food_court`: light `#0e7490`, dark `#0d7c96` (scalloped stall awning storefront)
  - `dessert`: light `#7e22ce`, dark `#9333ea` (ice cream cone)
  - `other`: light `#475569`, dark `#64748b` (chef hat)
- **Travel (10):**
  - `beach_coast`: light `#0369a1`, dark `#0374b5` (beach umbrella & wave)
  - `hill_nature`: light `#047857`, dark `#04845f` (twin mountain peaks)
  - `heritage_historical`: light `#9a3412`, dark `#c2410c` (historic arched fort gate)
  - `forest_wildlife`: light `#166534`, dark `#15803d` (tiger paw print)
  - `river_haor`: light `#0e7490`, dark `#0d7c96` (nouka boat on wave)
  - `island`: light `#1d4ed8`, dark `#2563eb` (palm tree island)
  - `religious_cultural`: light `#86198f`, dark `#a21caf` (dome sanctuary)
  - `park_resort`: light `#0f766e`, dark `#0d7d74` (evergreen park tree)
  - `museum_landmark`: light `#6d28d9`, dark `#7c3aed` (classical pediment museum)
  - `other`: light `#475569`, dark `#64748b` (4-point compass rose star)
- **Alerts (4 severities + 12 silhouettes):**
  - `extreme`: glyph `'!'`, light `#b91c1c`, dark `#dc2626`, `halo: true`
  - `severe`: glyph `'!'`, light `#c2410c`, dark `#d9480f`, `halo: true`
  - `moderate`: glyph `'▲'`, light `#b45309`, dark `#c25e0a`, `halo: false`
  - `minor`: glyph `'i'`, light `#0369a1`, dark `#0374b5`, `halo: false`
  - 12 silhouettes copied verbatim from `food_travel_alerts_pins_bloom_mock.html` (`weather_cyclone` 2-arm hurricane vortex with open eye cutout, `flood`, `earthquake`, `agriculture`, `health`, `cyber`, `power`, `transport`, `fact_check`, `unrest`, `law_enforcement`, `multi_hazard`).

- [ ] **Step 1: Write failing tests in `tests/unit/foodTravelAlertIcons.test.ts`**

Test assertions:
- Every value in `FOOD_CATEGORIES` (9), `TRAVEL_CATEGORIES` (10), and `ALERT_CATEGORIES` (12) has a non-empty `paths` array in its silhouette record.
- WCAG relative-luminance contrast against `#ffffff` is `>= 4.5` for every Food fill (light & dark), Travel fill (light & dark), and Alert Severity fill (light & dark).
- Review Focus #4: `resolveFoodCategory(null)` / `'unknown'` → `'other'`; `resolveTravelCategory(undefined)` → `'other'`; `resolveAlertCategory('bogus')` → `'multi_hazard'`; `resolveAlertSeverity('bogus')` → `'moderate'`; `resolveAlertPrecision(null)` → `'District-wide'`.
- Review Focus #5: Using a fake MapLibre `Map` (`hasImage` / `addImage` spies), `registerAlertBaseIcons` registers only base icons (count < 20, NOT all 144 permutations); `ensureAlertPinIconsForFeatures` registers exact missing `(precision, category, severity, theme)` sprites plus street stack sprites idempotently (calling twice adds 0 duplicate images).
- Safe no-op in Node without `document` / `Path2D`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/foodTravelAlertIcons.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `foodIcons.ts`, `travelIcons.ts`, and `alertIcons.ts`**

Copy exact `paths` (including `fillRule: 'evenodd'` cutouts) and hex values verbatim from `/home/bad/.gemini/antigravity/brain/cc86c409-2ad1-4d67-baad-8bbf5548b613/food_travel_alerts_pins_bloom_mock.html`. Do not delete or break legacy exports in `src/components/map/icons.ts` (keep `FOOD_GROUP_SVG_PATHS` / `TRAVEL_GLYPH_SVG_PATHS` for any untouched callers).

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/foodTravelAlertIcons.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/map/foodIcons.ts src/components/map/travelIcons.ts src/components/map/alertIcons.ts tests/unit/foodTravelAlertIcons.test.ts
git commit -m "feat(map): add Direction 3 icon modules for Food (9), Travel (10), and Alerts (12)"
```

---

### Task 3: Food 10-Layer Direction 3 WebGL Model & Bloom Grouping

**Files:**
- Modify: `src/components/map/layers/types.ts`
- Modify: `src/components/map/layers/food.ts`
- Modify: `src/components/map/layers/index.ts`
- Modify: `tests/unit/foodGroups.test.ts`
- Create: `tests/unit/overlayBloom.test.ts`

**Interfaces:**
- Consumes: `groupColocatedPoints`, `computeAdaptiveDensityScales`, `MAX_SPREAD_GROUP_SIZE`, `OVERLAY_BLOOM_DIM_OPACITY` from `./pinGrouping`; `foodIcons.ts` helpers.
- Produces from `layers/food.ts`:
  - `export const FOOD_LAYER_IDS = ['food-clusters', 'food-cluster-count', 'food-pois-selected-halo', 'food-pois-pin', 'food-pois-video-badge', 'food-pois-street-stack', 'food-pois-street-stack-count', 'food-pois-mini-orbit-center', 'food-pois-mini-orbit-center-count', 'food-pois-label'] as const;`
  - `export interface FoodBloomItem { id: string; category: FoodCategory; nameEn: string | null; nameBn: string | null; hasVideo: boolean; viewCount: number; rating: number | null; coordinates: [number, number]; }`
  - `export interface FoodBloomCategoryGroup { category: FoodCategory; count: number; hasVideo: boolean; memberIds: string[]; items: FoodBloomItem[]; }`
  - `export interface FoodBloomGroup { id: string; kind: 'street_fan' | 'mini_orbital'; coordinates: [number, number]; districtId: string | null; labelEn: string; labelBn: string; totalCount: number; hasVideo: boolean; memberIds: string[]; items: FoodBloomItem[]; categories: FoodBloomCategoryGroup[]; }`
  - `export function getFoodLayerFilters(excludedNodeId?: string | null): { allUnclustered: unknown[]; pin: unknown[]; videoBadge: unknown[]; streetStack: unknown[]; miniOrbitCenter: unknown[]; label: unknown[]; };`
  - `export function buildFoodPinIconImageExpression(theme: Theme): unknown[];`
  - `export function buildFoodStreetStackIconImageExpression(theme: Theme): unknown[];`
  - `export function prepareAdaptiveDensityFoodFeatures(fc: FoodPinsFeatureCollection): FoodPinsFeatureCollection;`
  - `export function buildFoodBloomGroups(fc: FoodPinsFeatureCollection): Map<string, FoodBloomGroup>;`
  - `export function buildFoodLayers(ctx: MapLayerContext): LayerSpecification[];`
- Produces from `layers/types.ts`:
  - `FOOD_CLUSTER_SOURCE_OPTIONS`: `clusterMaxZoom: 11`, `clusterRadius: 40`, `clusterProperties: { sumCount: ['+', ['coalesce', ['get', 'colocated_count'], 1]] }`.
  - `MapLayerContext`: add `foodBloomActiveId?: string | null; travelBloomActiveId?: string | null; alertBloomActiveId?: string | null;`.

- [ ] **Step 1: Update `tests/unit/foodGroups.test.ts` and add Food suite to `tests/unit/overlayBloom.test.ts`**

Assertions:
- `buildFoodLayers` returns 10 layers matching `FOOD_LAYER_IDS`, frosted clusters (`#f8fafc`/`#1e293b` light, `#161e27`/`#cbd5e1` dark), `food-pois-pin` with `icon-anchor: 'bottom'`, `food-pois-video-badge`, no `food-pois-circle` or `food-pois-video-ring`.
- Grouping test: 1 solo POI (`pin`), 2 co-located (`street_stack` `N=2`), 4 co-located (`street_stack` `N=4`), 8 co-located (`mini_orbit_center` `N=8`) produce exact matching IDs and `colocated_count` sum `=== 15` (zero double-counting).
- Idempotency & anomaly test (Review Focus #4): calling `prepareAdaptiveDensityFoodFeatures` twice returns identical features; non-finite coords dropped; unknown category normalized to `'other'`.
- Soft Dim & exclusion test: `foodBloomActiveId` excludes that node from `streetStack`/`miniOrbitCenter` filters and scales opacity by `OVERLAY_BLOOM_DIM_OPACITY` (`0.26`).
- Style-spec validation: `validateStyleMin` returns 0 errors on minimal style containing `buildFoodLayers` for both `'light'` and `'dark'`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/unit/foodGroups.test.ts tests/unit/overlayBloom.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update `layers/types.ts`, `layers/food.ts`, and `layers/index.ts`**

- Add `foodBloomActiveId`, `travelBloomActiveId`, `alertBloomActiveId` to `MapLayerContext`.
- Upgrade `FOOD_CLUSTER_SOURCE_OPTIONS`, `TRAVEL_CLUSTER_SOURCE_OPTIONS`, and `ALERT_PIN_SOURCE_OPTIONS` (`cluster: true`, `clusterMaxZoom: 9`, `clusterRadius: 38`, `clusterProperties: { sumCount, hasSevere: ['any', ['in', ['get', 'severity'], ['literal', ['extreme', 'severe']]]] }`).
- Implement `prepareAdaptiveDensityFoodFeatures`, `buildFoodBloomGroups`, `getFoodLayerFilters`, and 10-layer `buildFoodLayers` in `layers/food.ts`. Group strictly by `bucketKey = district_id ?? ''` using `groupColocatedPoints`. Sort stack items by `(has_video desc, rating desc, view_count desc, id asc)`.
- Export `./pinGrouping` from `layers/index.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test tests/unit/foodGroups.test.ts tests/unit/overlayBloom.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/map/layers/types.ts src/components/map/layers/food.ts src/components/map/layers/index.ts tests/unit/foodGroups.test.ts tests/unit/overlayBloom.test.ts
git commit -m "feat(food): implement 10-layer Direction 3 pin model, frosted clusters, and bloom grouping"
```

---

### Task 4: Travel 10-Layer Direction 3 WebGL Model & Bloom Grouping

**Files:**
- Modify: `src/components/map/layers/travel.ts`
- Modify: `src/components/map/layers/types.ts` (already updated in Task 3 — verify only)
- Modify: `tests/unit/travelUi.test.ts`
- Modify: `tests/unit/overlayBloom.test.ts`

**Interfaces:**
- Consumes: `pinGrouping.ts`, `travelIcons.ts`.
- Produces from `layers/travel.ts`:
  - `export const TRAVEL_LAYER_IDS = ['travel-clusters', 'travel-cluster-count', 'travel-pois-selected-halo', 'travel-pois-pin', 'travel-pois-video-badge', 'travel-pois-street-stack', 'travel-pois-street-stack-count', 'travel-pois-mini-orbit-center', 'travel-pois-mini-orbit-center-count', 'travel-pois-label'] as const;`
  - `export interface TravelBloomItem { id: string; category: TravelCategory; nameEn: string | null; nameBn: string | null; hasVideo: boolean; viewCount: number; rating: number | null; coordinates: [number, number]; }`
  - `export interface TravelBloomCategoryGroup { category: TravelCategory; count: number; hasVideo: boolean; memberIds: string[]; items: TravelBloomItem[]; }`
  - `export interface TravelBloomGroup { id: string; kind: 'street_fan' | 'mini_orbital'; coordinates: [number, number]; districtId: string | null; labelEn: string; labelBn: string; totalCount: number; hasVideo: boolean; memberIds: string[]; items: TravelBloomItem[]; categories: TravelBloomCategoryGroup[]; }`
  - `export function getTravelLayerFilters(excludedNodeId?: string | null): { allUnclustered: unknown[]; pin: unknown[]; videoBadge: unknown[]; streetStack: unknown[]; miniOrbitCenter: unknown[]; label: unknown[]; };`
  - `export function buildTravelPinIconImageExpression(theme: Theme): unknown[];`
  - `export function buildTravelStreetStackIconImageExpression(theme: Theme): unknown[];`
  - `export function prepareAdaptiveDensityTravelFeatures(fc: TravelPinsFeatureCollection): TravelPinsFeatureCollection;`
  - `export function buildTravelBloomGroups(fc: TravelPinsFeatureCollection): Map<string, TravelBloomGroup>;`
  - `export function buildTravelLayers(ctx: MapLayerContext): LayerSpecification[];`

- [ ] **Step 1: Update `tests/unit/travelUi.test.ts` and add Travel suite to `tests/unit/overlayBloom.test.ts`**

Assertions:
- `buildTravelLayers` returns 10 layers matching `TRAVEL_LAYER_IDS` (all visible when `lens === 'travel'`).
- Existing `is_travel_alert === true` co-rendering assertion in `travelUi.test.ts` remains passing and unchanged.
- Review Focus #3: `travelBloomActiveId` dims only `travel-pois-*` / `travel-clusters` — verify `buildNewsLayers` is unaffected when only `travelBloomActiveId` is set.
- Grouping, idempotency, zero double-counting, unknown-category → `'other'`, non-finite coord drop, and `validateStyleMin` for Light & Dark.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/unit/travelUi.test.ts tests/unit/overlayBloom.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement Direction 3 10-layer model in `src/components/map/layers/travel.ts`**

Mirror `layers/food.ts` structure using `travelIcons.ts` and `TRAVEL_CATEGORIES` (10 categories).

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test tests/unit/travelUi.test.ts tests/unit/overlayBloom.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/map/layers/travel.ts tests/unit/travelUi.test.ts tests/unit/overlayBloom.test.ts
git commit -m "feat(travel): implement 10-layer Direction 3 pin model, frosted clusters, and bloom grouping"
```

---

### Task 5: Alerts 13-Layer Clustered Direction 3 WebGL Model & Bloom Grouping

**Files:**
- Modify: `src/components/map/layers/alerts.ts`
- Modify: `tests/unit/overlayBloom.test.ts`

**Interfaces:**
- Consumes: `pinGrouping.ts`, `alertIcons.ts`, `NATIONAL_ALERT_ANCHOR` from `@/lib/alerts`.
- Produces from `layers/alerts.ts`:
  - `export const ALERT_PIN_LAYER_IDS = ['alert-clusters', 'alert-cluster-count', 'alert-cluster-pip', 'alert-pins-selected-halo', 'alert-pins-national', 'alert-pins-district', 'alert-pins-exact', 'alert-pins-severity-pip', 'alert-pins-street-stack', 'alert-pins-street-stack-count', 'alert-pins-mini-orbit-center', 'alert-pins-mini-orbit-center-count', 'alert-pins-label'] as const;`
  - `export interface AlertBloomItem { id: string; category: AlertCategory; severity: AlertSeverity; precision: AlertLocationPrecision; agencyEn: string; agencyBn: string; headlineEn: string; headlineBn: string; coordinates: [number, number]; }`
  - `export interface AlertBloomCategoryGroup { category: AlertCategory; highestSeverity: AlertSeverity; count: number; memberIds: string[]; items: AlertBloomItem[]; }`
  - `export interface AlertBloomGroup { id: string; kind: 'street_fan' | 'mini_orbital'; coordinates: [number, number]; districtId: string | null; labelEn: string; labelBn: string; totalCount: number; highestSeverity: AlertSeverity; memberIds: string[]; items: AlertBloomItem[]; categories: AlertBloomCategoryGroup[]; }`
  - `export function getAlertLayerFilters(excludedNodeId?: string | null): { allUnclustered: unknown[]; exact: unknown[]; district: unknown[]; national: unknown[]; severityPip: unknown[]; streetStack: unknown[]; miniOrbitCenter: unknown[]; label: unknown[]; };`
  - `export function buildAlertPinIconImageExpression(precision: Direction3PinShape, theme: Theme): unknown[];`
  - `export function buildAlertStreetStackIconImageExpression(theme: Theme): unknown[];`
  - `export function prepareAdaptiveDensityAlertFeatures(fc: AlertOverlayFeatureCollection): AlertOverlayFeatureCollection;`
  - `export function buildAlertBloomGroups(fc: AlertOverlayFeatureCollection): Map<string, AlertBloomGroup>;`
  - `export function buildAlertPinLayers(ctx: MapLayerContext): LayerSpecification[];`

- [ ] **Step 1: Add Alerts suite to `tests/unit/overlayBloom.test.ts`**

Assertions:
- `buildAlertPinLayers` returns 13 layers matching `ALERT_PIN_LAYER_IDS`; `alert-cluster-pip` filters on `['all', ['has', 'point_count'], ['==', ['get', 'hasSevere'], true]]`.
- Grouping rule: when `>= 2` features have `location_precision === 'National'`, consolidate them into a single node anchored at `NATIONAL_ALERT_ANCHOR` (`street_stack` for 2–6, `mini_orbit_center` for `>6`) while leaving 1 single National alert as a diamond `pin`. Do NOT break `computeNationalAlertCoordinates` / `mergeAlertsOverlayWithNational` in `src/lib/alerts.ts`.
- Localized alerts group by `(district_id ?? '', collision <= 0.0005°)` sorted by `(ALERT_SEVERITY_RANK desc, is_high_priority desc, issued_at_epoch desc, id asc)`.
- Review Focus #4 & #5: unknown category/severity/precision normalize safely; `prepareAdaptiveDensityAlertFeatures` is idempotent; `buildAlertPinIconImageExpression` uses primitive-key `concat` expression matching `getAlertPinImageId(precision, cat, sev, theme)` (no nested `['array']` expressions that trigger MapLibre warnings).
- `validateStyleMin` passes for Light & Dark with 0 errors.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/overlayBloom.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement 13-layer Direction 3 model in `src/components/map/layers/alerts.ts`**

Use MapLibre `['concat', 'alert-pin-', precisionSlug, '-', ['coalesce', ['get', 'alert_category'], 'multi_hazard'], '-', ['coalesce', ['get', 'severity'], 'moderate'], '-', theme]` for `icon-image` — zero giant 144-branch `match` trees and guaranteed parity with `getAlertPinImageId`. Set `alert-pins-exact` `icon-anchor: 'bottom'`, `icon-offset: [0, 9.5]`; offset `alert-pins-severity-pip` per precision (`Exact: [10.5, -29.5]`, `District-wide: [11, -11]`, `National: [12, -12]`).

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/overlayBloom.test.ts tests/unit/alerts.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/map/layers/alerts.ts tests/unit/overlayBloom.test.ts
git commit -m "feat(alerts): implement 13-layer clustered Direction 3 pin model and bloom grouping"
```

---

### Task 6: Shared Top-Layer Animated `<PinBloomOverlay />` & CSS

**Files:**
- Create: `src/components/map/PinBloomOverlay.tsx`
- Modify: `src/app/globals.css` (append after line 788)
- Modify: `tests/unit/overlayBloom.test.ts`

**Interfaces:**
- Consumes: `MAGNETIC_FAN_SHIFT_Y`, `computeMagneticFanHaloDiameter`, `computeMagneticFanOffsets`, `computeOrbitalBloomHaloDiameter`, `computeOrbitalBloomOffsets`, `computeOrbitalBloomRadius` from `./newsBloomGeometry`; icon palettes & silhouettes from `foodIcons.ts`, `travelIcons.ts`, `alertIcons.ts`.
- Produces from `PinBloomOverlay.tsx`:
  - `export type PinBloomOverlayKind = 'food' | 'travel' | 'alerts';`
  - `export interface PinBloomBadgeItem { id: string; labelEn: string; labelBn: string; subLabelEn: string; subLabelBn: string; fillLight: string; fillDark: string; silhouette: PinSilhouette; hasVideo?: boolean; severityGlyph?: '!' | '▲' | 'i'; severityColorLight?: string; severityColorDark?: string; }`
  - `export interface PinBloomCategorySlice { key: string; labelEn: string; labelBn: string; count: number; fillLight: string; fillDark: string; silhouette: PinSilhouette; memberIds: string[]; }`
  - `export interface PinBloomModel { id: string; overlay: PinBloomOverlayKind; kind: 'street_fan' | 'mini_orbital'; coordinates: [number, number]; labelEn: string; labelBn: string; totalCount: number; memberIds: string[]; items: PinBloomBadgeItem[]; categories: PinBloomCategorySlice[]; }`
  - `export function shouldShowBloomHalo(kind: 'street_fan' | 'mini_orbital', itemCount: number): boolean;` (returns `true` for `mini_orbital` or `street_fan` with `itemCount >= 3`; `false` for `N === 2` minimal fan matching News commit `f968271`)
  - `export function foodGroupToBloomModel(group: FoodBloomGroup): PinBloomModel;`
  - `export function travelGroupToBloomModel(group: TravelBloomGroup): PinBloomModel;`
  - `export function alertGroupToBloomModel(group: AlertBloomGroup): PinBloomModel;`
  - `export default function PinBloomOverlay(props: { map: MapLibreMap | null; theme: Theme; language: Language; activeModel: PinBloomModel | null; hoveredModel: PinBloomModel | null; selectedItemId: string | null; onClose: () => void; onSelectItem: (item: PinBloomBadgeItem, model: PinBloomModel) => void; onSelectCategory: (cat: PinBloomCategorySlice, model: PinBloomModel) => void; onSelectAll: (model: PinBloomModel) => void; }): React.ReactElement | null;`

- [ ] **Step 1: Add pure adapter & `shouldShowBloomHalo` tests to `tests/unit/overlayBloom.test.ts`**

Assertions:
- `shouldShowBloomHalo('street_fan', 2)` is `false`; `shouldShowBloomHalo('street_fan', 3)` is `true`; `shouldShowBloomHalo('mini_orbital', 2)` is `true`.
- `foodGroupToBloomModel`, `travelGroupToBloomModel`, and `alertGroupToBloomModel` preserve IDs, total counts, exact light/dark hex colors, `hasVideo`, and `severityGlyph` with zero empty silhouettes.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/overlayBloom.test.ts`
Expected: FAIL.

- [ ] **Step 3: Create `src/components/map/PinBloomOverlay.tsx` and append `.pin-bloom-*` CSS in `src/app/globals.css`**

- Reuse `.news-bloom-marker-peek` (`z-index: 35`), `.news-bloom-marker-active` (`z-index: 80`), `.news-bloom-veil` (`z-index: 50`), `.news-bloom-halo`, `.news-bloom-spokes`, `.news-bloom-pin`, `.news-bloom-beat`, `.news-bloom-corner-count`, `.news-bloom-close`, `.news-bloom-tooltip`, `.news-bloom-peek-disc`, and `.news-bloom-peek-tab`.
- Render the hub label pill below the halo (`top: Math.round(haloD / 2) + 10`) using `.pin-bloom-hub-label` so it never collides with bottom orbital badges (matching the approved mockup fix).
- Zero `innerHTML`; pure React JSX + `textContent`. Handle `Escape` key dismissal and `onClick`/`onPointerDown` `stopPropagation`.
- Add `@media (prefers-reduced-motion: reduce)` rule covering any new `.pin-bloom-*` selectors.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/overlayBloom.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/map/PinBloomOverlay.tsx src/app/globals.css tests/unit/overlayBloom.test.ts
git commit -m "feat(map): add shared animated PinBloomOverlay portal for Food, Travel, and Alerts"
```

---

### Task 7: Wire Layer Installation, Sync Hooks, Interactions, Tooltips & `BangladeshMap`

**Files:**
- Modify: `src/components/map/installMapLayers.ts`
- Modify: `src/components/map/hooks/useFoodPinsSync.ts`
- Modify: `src/components/map/hooks/useTravelPinsSync.ts`
- Modify: `src/components/map/hooks/useAlertsSync.ts`
- Modify: `src/components/map/hooks/useDistrictInteractions.ts`
- Modify: `src/components/map/BangladeshMap.tsx`
- Modify: `src/lib/mapTooltip.ts`, `src/components/map/tooltip.ts`, `src/i18n/map.ts`
- Update tests: `tests/unit/tooltip.test.ts`, `tests/unit/registry.test.ts`, `tests/unit/newsTimeWindow.test.ts`

**Interfaces:**
- Consumes: Tasks 1–6 exports.
- Key behavioral contracts:
  - `installMapLayers.ts`: remove duplicate `FOOD_LAYER_IDS` constant and import `FOOD_LAYER_IDS` from `./layers`; call `prepareAdaptiveDensityFoodFeatures`, `prepareAdaptiveDensityTravelFeatures`, `prepareAdaptiveDensityAlertFeatures` in `buildTransformedStyle` and `installMapLayers`; register `registerFoodDirection3Icons`, `registerTravelDirection3Icons`, `registerAlertBaseIcons`, and `ensureAlertPinIconsForFeatures`; in `syncMapLayerState`, apply `foodBloomActiveId` / `travelBloomActiveId` / `alertBloomActiveId` exclusion filters and `OVERLAY_BLOOM_DIM_OPACITY` (`0.26`).
  - `useFoodPinsSync.ts` / `useTravelPinsSync.ts` / `useAlertsSync.ts`: keep raw arrays in store (`setFoodPins(scopedFc.features)`, `setTravelPins(scopedFc.features)`, `setAlertsList(listResp.items)`) for exact ranked lists and district counts; push prepared resting features into MapLibre sources; populate `foodBloomGroupsRef` / `travelBloomGroupsRef` / `alertBloomGroupsRef` and per-overlay `buildMemberRepMap` so selecting a pin highlights its resting stack.
  - `useDistrictInteractions.ts`:
    - Update query layers to `food-pois-video-badge`, `food-pois-pin`, `food-pois-street-stack-count`, `food-pois-street-stack`, `food-pois-mini-orbit-center-count`, `food-pois-mini-orbit-center`, `food-clusters` (same pattern for Travel and Alerts including `alert-clusters` zoom expansion via `getClusterExpansionZoom`).
    - On hovering a `street_stack` or `mini_orbit_center`: trigger `onHoverOverlayBloom(overlay, id)` and render XSS-safe `renderOverlayGroupTooltip`.
    - On clicking a `street_stack` or `mini_orbit_center`: trigger `onOpenOverlayBloom(overlay, id)` (closes any active News bloom simultaneously).
    - Clicking outside collapses active overlay bloom before selecting the district underneath.
  - `BangladeshMap.tsx`:
    - Maintain `activeOverlayBloomState: { overlay: PinBloomOverlayKind; id: string; scopeKey: string } | null` and `hoveredOverlayBloomState` with `overlayBloomScopeKey` built from `[effectiveLens, foodCategories, foodHasVideoOnly, foodDistrictPcode, travelCategories, travelSeasons, travelHasVideoOnly, travelDistrictPcode, overlays.alerts, alertCategories, alertSeverities, alertHighPriorityOnly, alertShowNational]`.
    - Opening an overlay bloom clears `activeBloomState` (News); opening a News bloom clears `activeOverlayBloomState` (Review Focus #3).
    - Auto-dismiss on zoom out (`zoom <= 11.05` for Food/Travel, `zoom <= 9.05` for Alerts).
    - Hub category click applies the existing store filter and opens the existing ranked list / alert panel (`setFoodCategories([cat]) + setIsFoodListOpen(true)` for Food; `setTravelCategories([cat]) + setIsTravelListOpen(true)` for Travel; `setAlertCategories([cat])` + select district/panel for Alerts) — zero drawer/list/strip redesign.

- [ ] **Step 1: Add failing tooltip tests (`tests/unit/tooltip.test.ts`) and update legacy layer-ID expectations (`tests/unit/registry.test.ts`, `tests/unit/newsTimeWindow.test.ts`)**

Test assertions:
- `renderOverlayGroupTooltip` renders EN/BN count and click hint via `textContent` with XSS payload safely escaped as plain text.
- `renderAlertClusterTooltip` renders active alert count + severe indicator text safely.
- `registry.test.ts` checks `food-pois-pin` and `travel-pois-pin`.
- `newsTimeWindow.test.ts` checks `news-pins-exact` index strictly greater than `travel-pois-pin` (z-order invariant).

- [ ] **Step 2: Run affected tests to verify failures**

Run: `bun test tests/unit/tooltip.test.ts tests/unit/registry.test.ts tests/unit/newsTimeWindow.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement updates in `mapTooltip.ts`, `tooltip.ts`, `i18n/map.ts`, `installMapLayers.ts`, the 3 sync hooks, `useDistrictInteractions.ts`, and `BangladeshMap.tsx`**

Follow the exact contracts above. Also keep `food-pois-selected-halo`, `travel-pois-selected-halo`, and `alert-pins-selected-halo` synchronized with `repMap.get(selectedId) ?? selectedId`.

- [ ] **Step 4: Run full unit suite and typecheck**

Run: `bun run typecheck && bun test tests/unit`
Expected: exit 0, all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mapTooltip.ts src/components/map/tooltip.ts src/i18n/map.ts src/components/map/installMapLayers.ts src/components/map/hooks/useFoodPinsSync.ts src/components/map/hooks/useTravelPinsSync.ts src/components/map/hooks/useAlertsSync.ts src/components/map/hooks/useDistrictInteractions.ts src/components/map/BangladeshMap.tsx tests/unit/tooltip.test.ts tests/unit/registry.test.ts tests/unit/newsTimeWindow.test.ts
git commit -m "feat(map): wire Direction 3 Food, Travel, and Alerts pins, clusters, tooltips, and bloom portals"
```

---

### Task 8: `MapKeyV2` Legend Update, E2E Layer Sync & Final Verification

**Files:**
- Modify: `src/components/hud/MapKeyV2.tsx`
- Modify: `e2e/map-smoke.spec.ts`

**Interfaces:**
- Consumes: `FOOD_CATEGORY_PIN_FILL`, `FOOD_CATEGORY_SILHOUETTES` (`foodIcons.ts`), `TRAVEL_CATEGORY_PIN_FILL`, `TRAVEL_CATEGORY_SILHOUETTES` (`travelIcons.ts`), `ALERT_SEVERITY_PIN_FILL`, `ALERT_CATEGORY_SILHOUETTES`, `ALERT_SEVERITY_META_V3` (`alertIcons.ts`).

- [ ] **Step 1: Update `src/components/hud/MapKeyV2.tsx` Food, Travel, and Alerts blocks**

- Food block: Direction 3 teardrop pin, frosted cluster, `has_video` Broadsheet Ink pip, street stack/hub hint, and all 9 Food category swatches + silhouettes (matching `NEWS_CATEGORIES` grid layout in the same file).
- Travel block: Direction 3 teardrop pin, frosted cluster, `has_video` pip, optional co-rendered News travel alert mini-pin (when `travelShowNewsAlerts` is ON), and all 10 Travel category swatches + silhouettes.
- Alerts block (when `hasLiveNewsApi`): 4 CAP severities (`! / ! / ▲ / i`), 3 precision shapes (`Exact` teardrop, `District-wide` squircle, `National` diamond), frosted alert cluster with red pip, and 12 Alert category silhouettes.

- [ ] **Step 2: Update `e2e/map-smoke.spec.ts` layer ID list**

Replace legacy `food-pois-circle` with the Direction 3 `FOOD_LAYER_IDS` / `TRAVEL_LAYER_IDS` / `ALERT_PIN_LAYER_IDS` entries matching the News 14-layer smoke assertions.

- [ ] **Step 3: Run full static verification**

Run:
```bash
npx tsc --noEmit && \
npx eslint --max-warnings=0 \
  src/components/map/layers/pinGrouping.ts \
  src/components/map/pinCanvasPrimitives.ts \
  src/components/map/foodIcons.ts \
  src/components/map/travelIcons.ts \
  src/components/map/alertIcons.ts \
  src/components/map/PinBloomOverlay.tsx \
  src/components/map/layers/food.ts \
  src/components/map/layers/travel.ts \
  src/components/map/layers/alerts.ts \
  src/components/map/layers/types.ts \
  src/components/map/layers/index.ts \
  src/components/map/installMapLayers.ts \
  src/components/map/hooks/useFoodPinsSync.ts \
  src/components/map/hooks/useTravelPinsSync.ts \
  src/components/map/hooks/useAlertsSync.ts \
  src/components/map/hooks/useDistrictInteractions.ts \
  src/components/map/BangladeshMap.tsx \
  src/components/map/tooltip.ts \
  src/lib/mapTooltip.ts \
  src/components/hud/MapKeyV2.tsx \
  e2e/map-smoke.spec.ts && \
bun test tests/unit
```
Expected: exit 0 for typecheck, 0 warnings/errors for eslint, 100% pass for `bun test tests/unit`.

- [ ] **Step 4: Live Playwright Chromium visual verification**

Start/verify dev server (`http://localhost:3000`) and run a headless Playwright script (`/home/bad/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome`) checking:
- `/?lens=food` (Light & Dark): Direction 3 layers mounted, frosted clusters render, 0 console errors, 0 MapLibre missing-image/style warnings.
- `/?lens=travel` (Light & Dark): Direction 3 layers mounted, `news-pins-*` strictly above `travel-pois-pin`, 0 console errors, 0 MapLibre warnings.
- Alerts overlay toggled ON (Light & Dark, with mocked or live alerts): all 13 `alert-*` layers mounted, lazy icons registered cleanly, 0 console errors, 0 MapLibre warnings.
- Capture and visually inspect screenshots before finishing.

- [ ] **Step 5: Commit**

```bash
git add src/components/hud/MapKeyV2.tsx e2e/map-smoke.spec.ts
git commit -m "feat(hud): update MapKeyV2 legend and e2e checks for Direction 3 Food, Travel, and Alerts pins"
```

---

## Self-Review Check

- **Spec coverage:** Covers Food (9 categories, Task 2 + 3), Travel (10 categories + co-rendering invariant, Task 2 + 4), Alerts (12 categories + 4 severities + 3 precisions + lazy sprite registration, Task 2 + 5), shared bloom mechanics (Task 1 + 6), full wiring + tooltips + zoom/scope invalidation (Task 7), and legend/e2e/verification (Task 8). Weather, drawers, ranked lists, and filter strips explicitly excluded.
- **Type consistency:** `FOOD_LAYER_IDS`, `TRAVEL_LAYER_IDS`, `ALERT_PIN_LAYER_IDS`, `OVERLAY_BLOOM_DIM_OPACITY`, `PinBloomModel`, `foodGroupToBloomModel`, `travelGroupToBloomModel`, `alertGroupToBloomModel`, `buildMemberRepMap`, `ensureAlertPinIconsForFeatures` match identically across every task's Interfaces block.
- **Review Focus coverage:** All 5 edge/failure modes have explicit pinning tests in Tasks 1, 2, 3, 4, 5, and 7.
