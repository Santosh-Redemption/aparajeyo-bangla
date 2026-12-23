# Broadsheet News Pins — Map & Icon Bugfix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix all 17 verified logical, visual-geometry, interaction, sync, and UI safety bugs on `feat/broadsheet-news-pins` (`cd8c615`) in worktree `/home/bad/Documents/Labs/Hackathon/.worktrees/aparajeyo-bangla-broadsheet-news-pins`.

**Architecture:** Fix bugs bottom-up across five decoupled boundaries: (1) pure adaptive-density preprocessing and district counting, (2) MapLibre pin/pip/cluster layer geometry, filters, and z-order, (3) store/SSE/hook synchronization and theme-switch cleanup, (4) map click/hover interactions for colocated pills and alert-hover cleanup, and (5) drawer null-safety, category normalization, MapKey dividers, and e2e hit-test filters. Every task follows strict TDD with `bun test tests/unit`.

**Tech Stack:** TypeScript, Next.js App Router, MapLibre GL JS (`@maplibre/maplibre-gl-style-spec`), Zustand (`useMapStore`), Bun test runner (`node:test` + `node:assert/strict`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-broadsheet-news-pins-design.md` (plus the 17 verified findings from the `cd8c615` map & icon verification audit).

## Global Constraints

- Work exclusively in worktree `/home/bad/Documents/Labs/Hackathon/.worktrees/aparajeyo-bangla-broadsheet-news-pins` on branch `feat/broadsheet-news-pins`.
- Do not touch the 4 unstaged `public/maplibre/*` files.
- All MapLibre expressions MUST pass `@maplibre/maplibre-gl-style-spec` `validateStyleMin` for both `'light'` and `'dark'` themes (no `feature-state` in layout properties; flat `'all'` filters; valid expression return types).
- Never use `innerHTML` in `src/lib/mapTooltip.ts` (strictly `textContent` / DOM nodes).
- Preserve `SelectionSource` union (`'map' | 'weather' | 'alert' | 'news' | 'search' | 'url'`) in `src/store/useMapStore.ts` so `src/lib/analytics.ts` remains unchanged.
- All user-facing copy added to `src/i18n/map.ts` MUST provide both `en` and `bn` strings.
- Verification gate before claiming completion: `bun run test:unit`, `bun run typecheck`, and `bun run lint` must all exit 0 with 0 warnings on touched files.

## Review Focus

- **Double-pass preprocessing with leading `National` feature:** `getPreparedNewsPinsData` called on theme switch when `newsPins` originally contained `National` items must never reset `colocated_count` to `1` or leave `National` features in `news-pins` source (pinned in Task 1).
- **Unknown `location_precision` with `is_travel_alert: true`:** Features whose `location_precision` is not `'Exact' | 'Upazila' | 'District-wide' | 'National'` must render as an Upazila squircle rather than an orphan label + orphan alert pip (pinned in Task 2).
- **SSE edit flipping `is_travel_alert` from `true` to `false`:** `upsertNewsFeature` must remove the demoted story from `travelNewsAlertsSlice`, not leave a stale travel alert pinned on the Travel lens (pinned in Task 3).
- **MapLibre array-property serialization on `queryRenderedFeatures`:** MapLibre stringifies array properties like `colocated_member_ids` in rendered feature results; `parseColocatedMemberIds` must handle both `string[]` and JSON-encoded `string` safely without throwing (pinned in Task 4).
- **Null `district_id` (`National` item) + unknown category slug (`'sports'`) in District News tab:** `filterDistrictLiveNews` must skip null `district_id` without throwing, and unknown categories must roll into `'other'` for both pill counts and category filtering (pinned in Task 5).

---

### Task 1: Idempotent Adaptive-Density Preprocessing, National Stripping, District-Aware Grouping & Counts

**Fixes:** Bugs #1, #6 (data), #9 (member-to-rep index), #10 (count summing), #12.

**Files:**
- Modify: `src/components/map/layers/news.ts:168-320`
- Modify: `src/components/map/installMapLayers.ts:74-86`
- Test: `tests/unit/newsTimeWindow.test.ts`

**Interfaces:**
- Consumes: `NewsDaySliceFeatureCollection`, `NewsTimeWindow`, `isEpochInNewsWindow`, `districtPcodeToSlug`
- Produces:
  - `prepareAdaptiveDensityNewsFeatures(fc: NewsDaySliceFeatureCollection): NewsDaySliceFeatureCollection` — strips `National` and non-Point features; deterministically sorts by `id` before grouping; requires matching `district_id` (case-insensitive) within `EXACT_COLLISION_DEG` (`0.0005°`); idempotent across repeated passes (preserves/sums existing `colocated_count`, ORs `has_travel_alert`, concatenates deduplicated sorted `colocated_member_ids: string[]`, keeps `density_scale: 1` for pills).
  - `buildColocatedMemberRepMap(fc: NewsDaySliceFeatureCollection | null): Map<string, string>` — maps every member ID in `colocated_member_ids` (or feature `id`) to its displayed representative feature `id`.
  - `applyNewsCountsToCentroids(centroids: GeoJSON.FeatureCollection, newsFc: NewsDaySliceFeatureCollection | null, timeWindow: NewsTimeWindow | null): GeoJSON.FeatureCollection` — sums `Math.max(1, Number(colocated_count ?? 1))` per feature.
  - `applyNewsCountsToDistricts(districts: GeoJSON.FeatureCollection, newsFc: NewsDaySliceFeatureCollection | null, timeWindow: NewsTimeWindow | null): GeoJSON.FeatureCollection` — applies identical live `newsCount` property to `bangladesh-districts` polygon features.
  - `getPreparedNewsPinsData(newsPins: MapDataSnapshot['newsPins']): GeoJSON.FeatureCollection` (exported or tested via `buildTransformedStyle`) — checks every feature (not just `features[0]`) and ensures no `'National'` features slip through.

- [ ] **Step 1: Write failing unit tests in `tests/unit/newsTimeWindow.test.ts`**

Add tests asserting:
1. `prepareAdaptiveDensityNewsFeatures` excludes `location_precision: 'National'` and non-Point features from output.
2. Calling `prepareAdaptiveDensityNewsFeatures` twice (and calling `buildTransformedStyle` with a slice that had a `National` feature first + 3 colocated stories) preserves `colocated_count: 3`, `has_travel_alert`, and `colocated_member_ids` (idempotent).
3. Grouping is independent of input order (`[A, B, C]` vs `[B, A, C]` within `0.0004°` steps produce identical groups) and does NOT merge two points within `0.0002°` that have different `district_id` (`BD-13` vs `BD-33`).
4. When 1 travel alert (`id: 'b'`, `is_travel_alert: true`) and 1 normal story (`id: 'a'`, `is_travel_alert: false`) share a centroid, collapsed feature has `colocated_count: 2`, `has_travel_alert: true`, and `colocated_member_ids: ['a', 'b']`.
5. `buildColocatedMemberRepMap(prepared)` maps both `'a'` and `'b'` to `'a'`.
6. `applyNewsCountsToCentroids` and `applyNewsCountsToDistricts` count `3` (not `1`) when given an already-collapsed `colocated_count: 3` feature.

- [ ] **Step 2: Run unit test file to verify new tests fail**

Run: `bun test tests/unit/newsTimeWindow.test.ts`
Expected: FAIL on the 6 new assertions (`National` still present, second pass resets `colocated_count` to `1`, `buildColocatedMemberRepMap` / `applyNewsCountsToDistricts` not exported, cross-district merge occurs).

- [ ] **Step 3: Implement preprocessing & counting fixes in `src/components/map/layers/news.ts` and `src/components/map/installMapLayers.ts`**

1. In `src/components/map/layers/news.ts`:
   - In `prepareAdaptiveDensityNewsFeatures`:
     - Filter to localized `Point` features (`location_precision !== 'National'`, `geometry?.type === 'Point'`, finite `lng`/`lat`).
     - Sort localized features deterministically by `String(f.properties.id ?? f.id ?? '')` before grouping.
     - Group when `Math.hypot(lng - grp.lng, lat - grp.lat) <= EXACT_COLLISION_DEG` AND `(f.properties.district_id ?? '').toUpperCase() === grp.districtId`.
     - For each group (both `length === 1` and `length >= 2`), compute:
       - `totalCount = sum(Math.max(1, Number(props.colocated_count ?? 1)))`
       - `hasTravelAlert = some(Boolean(props.has_travel_alert || f.properties.is_travel_alert))`
       - `memberIds = sorted unique union of Array.isArray(props.colocated_member_ids) ? props.colocated_member_ids : [String(f.properties.id ?? f.id ?? '')]`
     - Stamp `colocated_count: totalCount`, `has_travel_alert: hasTravelAlert`, `colocated_member_ids: memberIds`, and `density_scale` (`1` when `totalCount >= 2`, otherwise adaptive neighbor scale).
     - Return `{ ...fc, features: finalLocalized }` (no `nationalFeatures`).
   - Export `buildColocatedMemberRepMap(fc: NewsDaySliceFeatureCollection | null): Map<string, string>`.
   - Extract shared helper `computeNewsCountsByDistrictSlug(newsFc, timeWindow)` summing `Math.max(1, Number((feature.properties as Record<string, unknown>).colocated_count ?? 1))` and use it in both `applyNewsCountsToCentroids` and new exported `applyNewsCountsToDistricts`.
2. In `src/components/map/installMapLayers.ts`:
   - Update `getPreparedNewsPinsData` so it returns `newsPins` directly only when `newsPins.features.every((f) => (f.properties.location_precision as string) !== 'National' && 'density_scale' in (f.properties as unknown as Record<string, unknown>))`; otherwise returns `prepareAdaptiveDensityNewsFeatures(newsPins)`.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/unit/newsTimeWindow.test.ts`
Expected: PASS (all existing + 6 new tests green).

- [ ] **Step 5: Commit**

```bash
git add src/components/map/layers/news.ts src/components/map/installMapLayers.ts tests/unit/newsTimeWindow.test.ts
git commit -m "fix(news): make adaptive density prep idempotent, strip National from source, and sum colocated counts"
```

---

### Task 2: Pin Anchor Geometry, Alert-Pip Scaling, Colocated Alert Pip, Cluster Radius/Overlap, Z-Order & Dead Code Cleanup

**Fixes:** Bugs #3, #5, #6 (layer), #7, #8, #9 (halo radius), #13, #17 (`newsIcons.ts` dead code).

**Files:**
- Modify: `src/components/map/newsIcons.ts:8-43, 241-243, 470-515`
- Modify: `src/components/map/layers/news.ts:19-165, 325-584`
- Modify: `src/components/map/layers/index.ts:20-77`
- Modify: `src/components/map/installMapLayers.ts:52-72, 245-375`
- Test: `tests/unit/newsTimeWindow.test.ts`, `tests/unit/newsIcons.test.ts`

**Interfaces:**
- Consumes: `colocated_count`, `has_travel_alert`, `density_scale` properties from Task 1.
- Produces:
  - Updated `NEWS_PIN_LAYER_IDS` including `'news-pins-colocated-alert-pip'` with order:
    `['news-clusters', 'news-cluster-count', 'news-pins-selected-halo', 'news-pins-district', 'news-pins-upazila', 'news-pins-exact', 'news-pins-alert-pip', 'news-pins-colocated', 'news-pins-colocated-count', 'news-pins-colocated-alert-pip', 'news-pins-label']`
  - `getNewsLayerFilters(newsCategories, timeWindow, travelAlertsOnly)` returning `colocatedAlertPip` and routing unrecognized localized `location_precision` into `upazila`.
  - `buildAllMapLayers(ctx)` stacking `NEWS_PIN_LAYER_IDS` above `civic-labels` and above `travel` POIs (synced in `CUSTOM_MAP_LAYER_IDS`).

- [ ] **Step 1: Write failing unit tests in `tests/unit/newsTimeWindow.test.ts` and `tests/unit/newsIcons.test.ts`**

Add tests in `tests/unit/newsTimeWindow.test.ts` asserting:
1. `news-pins-exact` sets `'icon-anchor': 'bottom'` and `'icon-offset': [0, 9.5]`; `news-pins-label` uses `'match'` on `location_precision` (`'Exact'` → `[0, 0.55]`, fallback `[0, 1.85]`).
2. `news-pins-alert-pip` `icon-size` uses `high`-tier stops (`0.96`, `1.06`, `1.24`) multiplied by `density_scale`, and `'Exact'` offset is `[10.5, -29.5]`, `'District-wide'` is `[10, -10]`, fallback (`Upazila`) is `[12.5, -12.5]`.
3. `news-pins-colocated-alert-pip` exists right after `news-pins-colocated-count`, filters on `has_travel_alert === true`, and `news-pins-colocated` tints `circle-stroke-color` to `palette.alertPipFill` when `has_travel_alert === true`.
4. `news-pins-alert-pip` appears BEFORE `news-pins-colocated` in `NEWS_PIN_LAYER_IDS` and `buildNewsLayers` output; all three pin layers set priority `symbol-sort-key` (`high` = 3, `std` = 2, `quiet` = 1).
5. `news-clusters` `circle-radius` steps on `['coalesce', ['get', 'sumCount'], ['get', 'point_count']]`, and `news-cluster-count` sets `'text-allow-overlap': true` and `'text-ignore-placement': true`.
6. `news-pins-selected-halo` `circle-radius` multiplies zoom interpolation by `['coalesce', ['get', 'density_scale'], 1]`.
7. `getNewsLayerFilters` routes unknown precision `'Division-wide'` (with `is_travel_alert: true`) into `filters.upazila` (evaluated via `createExpression` from `@maplibre/maplibre-gl-style-spec`).
8. `buildAllMapLayers` places `news-pins-exact` after `civic-labels` and after `travel-pois-circle`, and `validateStyleMin` passes with 0 errors for both `'light'` and `'dark'` styles (including `NEWS_CLUSTER_SOURCE_OPTIONS`).
9. In `tests/unit/newsIcons.test.ts`: remove test of deleted `getNewsDistrictPinImageId` and verify `NEWS_PIN_PALETTE` has no unused Direction 1/2 keys (`ink`, `paper`, `glyphOnInk`, `glyphOnPaper`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/unit/newsTimeWindow.test.ts tests/unit/newsIcons.test.ts`
Expected: FAIL on all new geometry/filter/z-order/palette assertions.

- [ ] **Step 3: Implement layer, icon, and stacking updates**

1. `src/components/map/newsIcons.ts`:
   - Remove unused Direction 1/2 fields (`ink`, `paper`, `glyphOnInk`, `glyphOnPaper`) from `NewsPinPalette` and `NEWS_PIN_PALETTE`.
   - Remove unused `getNewsDistrictPinImageId`.
   - In `drawAlertPip`, reduce outer ring radius from `12`→`10.5` and inner dot radius from `8`→`7` canvas px so visual size stays crisp at the matched `high`-tier zoom scale (`0.96/1.06/1.24`).
2. `src/components/map/layers/news.ts`:
   - Reorder `NEWS_PIN_LAYER_IDS`: move `'news-pins-alert-pip'` before `'news-pins-colocated'`, and add `'news-pins-colocated-alert-pip'` after `'news-pins-colocated-count'`.
   - In `getNewsLayerFilters`:
     - Update `upazila` precision predicate from `['==', ['get', 'location_precision'], 'Upazila']` to `['!', ['in', ['get', 'location_precision'], ['literal', ['Exact', 'District-wide', 'National']]]]` so unknown localized precisions render as squircles instead of orphan labels/pips.
     - Add `colocatedAlertPip`: `['all', ...unclusteredPredicates, ['>=', ['coalesce', ['get', 'colocated_count'], 1], 2], ['==', ['get', 'has_travel_alert'], true]]` (and when `travelAlertsOnly` is true, match `['==', ['coalesce', ['get', 'has_travel_alert'], ['get', 'is_travel_alert'], false], true]` in `extra` so colocated travel-alert pills pass even when `rep` wasn't originally flagged).
   - Add `buildPrioritySortKeyExpression()`: `['case', highPred, 3, stdPred, 2, 1]` and set `'symbol-sort-key'` on `news-pins-district`, `news-pins-upazila`, `news-pins-exact`.
   - In `buildNewsLayers`:
     - When `showTravelNewsAlerts` is true, pass `null` as `timeWindow` into `getNewsLayerFilters` (matching Task 3 so hidden `newsScrubberMinute` never filters Travel lens alerts).
     - `news-clusters`: `circle-radius: ['step', ['coalesce', ['get', 'sumCount'], ['get', 'point_count']], 13, 10, 17, 30, 21]`.
     - `news-cluster-count`: add `'text-allow-overlap': true`, `'text-ignore-placement': true`.
     - `news-pins-selected-halo`: multiply zoom `circle-radius` by `['coalesce', ['get', 'density_scale'], 1]`: `['interpolate', ['linear'], ['zoom'], 6, ['*', 20, ['coalesce', ['get', 'density_scale'], 1]], 10, ['*', 23, ['coalesce', ['get', 'density_scale'], 1]], 14, ['*', 26, ['coalesce', ['get', 'density_scale'], 1]]]`.
     - `news-pins-exact`: add `'icon-anchor': 'bottom'`, `'icon-offset': [0, 9.5]`.
     - `news-pins-alert-pip`: place immediately after `news-pins-exact`; set `icon-size` stops to `0.96 / 1.06 / 1.24` × `density_scale`; set `icon-offset` `match`: `'Exact'` → `[10.5, -29.5]`, `'District-wide'` → `[10, -10]`, fallback → `[12.5, -12.5]`.
     - `news-pins-colocated`: set `circle-stroke-color` to `['case', ['==', ['get', 'has_travel_alert'], true], palette.alertPipFill, palette.clusterRing]`.
     - Add `news-pins-colocated-alert-pip` right after `news-pins-colocated-count`: `type: 'symbol'`, `filter: filters.colocatedAlertPip`, `icon-image: getNewsAlertPipImageId(ctx.theme)`, `icon-size: 1`, `icon-offset: ['step', ['coalesce', ['get', 'colocated_count'], 2], ['literal', [10, -10]], 10, ['literal', [12, -12]], 30, ['literal', [15, -15]]]`, `'icon-allow-overlap': true`, `'icon-ignore-placement': true`.
     - `news-pins-label`: `text-offset: ['match', ['get', 'location_precision'], 'Exact', ['literal', [0, 0.55]], ['literal', [0, 1.85]]]`.
3. `src/components/map/layers/index.ts` & `src/components/map/installMapLayers.ts`:
   - In `buildAllMapLayers`: extract `NEWS_PIN_LAYER_IDS` from `registryLayers` and append them after `travel` layers (so News pins render above `civic-labels` and co-rendered Travel news alerts render above Travel POIs/clusters, while `developing-event` layers remain on top when active — place `NEWS_PIN_LAYER_IDS` right before `eventStoryLayers` or after `travel` and put `eventStoryLayers` last).
   - Mirror the updated layer order in `CUSTOM_MAP_LAYER_IDS`.
   - In `syncMapLayerState`: pass `showTravelNewsAlerts ? null : newsTimeWindow` into `getNewsLayerFilters`; sync `news-pins-colocated-alert-pip` filter, `icon-image`, and `icon-opacity`; update `news-pins-colocated` `circle-stroke-color` expression on theme sync.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/unit/newsTimeWindow.test.ts tests/unit/newsIcons.test.ts tests/unit/registry.test.ts`
Expected: PASS (0 failures, `validateStyleMin` passes light & dark).

- [ ] **Step 5: Commit**

```bash
git add src/components/map/newsIcons.ts src/components/map/layers/news.ts src/components/map/layers/index.ts src/components/map/installMapLayers.ts tests/unit/newsTimeWindow.test.ts tests/unit/newsIcons.test.ts
git commit -m "fix(map): align teardrop anchor and alert pip scale, fix cluster sizing, colocated alerts, and z-order"
```

---

### Task 3: Live News Sync, Travel SSE & Time-Window Parity, District `newsCount`, Member-ID Halo Mapping & Theme-Switch Cleanup

**Fixes:** Bugs #1 (sync), #9 (memberId→repId feature-state), #10 (`bangladesh-districts` + `districtsReady`), #14, #15 (rapid theme toggle race).

**Files:**
- Modify: `src/store/useMapStore.ts:1196-1267`
- Modify: `src/components/map/hooks/useNewsPinsSync.ts:19-325`
- Modify: `src/components/map/BangladeshMap.tsx:240-265, 380-405, 445-470`
- Test: `tests/unit/mapStore.test.ts`, `tests/unit/newsTimeWindow.test.ts`

**Interfaces:**
- Consumes: `buildColocatedMemberRepMap`, `applyNewsCountsToCentroids`, `applyNewsCountsToDistricts` from Task 1.
- Produces:
  - `UseNewsPinsSyncParams` extended with `enrichedGeoJsonRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>` and `districtsReady: boolean`.
  - `useMapStore.upsertNewsFeature` / `removeNewsFeature` keeping `travelNewsAlertsSlice` in sync on SSE upserts, alert-flag demotions, and removals.

- [ ] **Step 1: Write failing unit tests in `tests/unit/mapStore.test.ts`**

Add tests asserting:
1. `upsertNewsFeature` updates an existing feature inside `travelNewsAlertsSlice` when `is_travel_alert: true`, appends a new travel alert when `travelNewsAlertsSlice` is loaded, and removes the feature from `travelNewsAlertsSlice` if an SSE update flips `is_travel_alert` to `false`.
2. `removeNewsFeature` removes matching `payload.id` from both `newsDaySlice` and `travelNewsAlertsSlice`.

- [ ] **Step 2: Run store tests to verify failure**

Run: `bun test tests/unit/mapStore.test.ts`
Expected: FAIL because `upsertNewsFeature` and `removeNewsFeature` never update `travelNewsAlertsSlice`.

- [ ] **Step 3: Implement store, `useNewsPinsSync`, and `BangladeshMap` fixes**

1. `src/store/useMapStore.ts`:
   - In `upsertNewsFeature`: when `state.travelNewsAlertsSlice` is non-null, upsert `feature` if `feature.properties.is_travel_alert` is true, or filter it out if `is_travel_alert` is false.
   - In `removeNewsFeature`: also filter `payload.id` out of `state.travelNewsAlertsSlice` when non-null.
2. `src/components/map/hooks/useNewsPinsSync.ts`:
   - Add `enrichedGeoJsonRef` and `districtsReady` to `UseNewsPinsSyncParams`.
   - Maintain `colocatedMemberRepMapRef = useRef<Map<string, string>>(new Map())`.
   - In selected-pin `useEffect` and after `newsSrc.setData(displaySlice)`: resolve `const resolveRepId = (id: string) => colocatedMemberRepMapRef.current.get(id) ?? id` before calling `map.setFeatureState({ source: 'news-pins', id: resolveRepId(...) }, ...)`.
   - In the sync `useEffect`:
     - In `isTravelMode`: do NOT filter by `newsTimeWindow` (ignore hidden `newsScrubberMinute`); merge `newsDaySlice` travel alerts so `newsDaySlice` SSE edits supersede older entries in `travelNewsAlertsSlice` with matching `id`.
     - Strip `location_precision === 'National'` in `visibleSlice` before calling `prepareAdaptiveDensityNewsFeatures(visibleSlice)`.
     - Update `colocatedMemberRepMapRef.current = buildColocatedMemberRepMap(displaySlice)`.
     - When `!isTravelMode && districtsReady`: update BOTH `districtCentroidsGeoJsonRef.current` (`applyNewsCountsToCentroids` → `district-centroids`) AND `enrichedGeoJsonRef.current` (`applyNewsCountsToDistricts` → `bangladesh-districts`). Add `districtsReady` and `enrichedGeoJsonRef` to dependency array.
3. `src/components/map/BangladeshMap.tsx`:
   - Pass `enrichedGeoJsonRef` and `districtsReady` to `useNewsPinsSync`.
   - In `map.on('load')` (`lines 380-405`), when `getNewsService() !== null`, also apply `applyNewsCountsToDistricts(geojson, newsGeoJsonRef.current, newsTimeWindowRef.current)` to `geojson` before setting `enrichedGeoJsonRef.current` and `bangladesh-districts` source data.
   - In theme-switch `useEffect` (`lines 445-465`), store named `handleStyleLoad`, guard with `let cancelled = false`, and return cleanup `() => { cancelled = true; window.clearTimeout(fallbackTimer); map.off('style.load', handleStyleLoad); }`.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/unit/mapStore.test.ts tests/unit/newsTimeWindow.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/store/useMapStore.ts src/components/map/hooks/useNewsPinsSync.ts src/components/map/BangladeshMap.tsx tests/unit/mapStore.test.ts
git commit -m "fix(news): sync travel SSE/window, district newsCount, colocated selected halo, and theme switch cleanup"
```

---

### Task 4: Colocated Pill Hover/Click UX, Delete Duplicate Mousemove Alert Click & Clear Stuck Hover State

**Fixes:** Bugs #2, #4, #15 (hover feature-state).

**Files:**
- Modify: `src/i18n/map.ts` (add `'tooltip.colocatedStories'`)
- Modify: `src/lib/mapTooltip.ts:346-365`
- Modify: `src/store/useMapStore.ts` (add `newsColocatedFilterIds`, `newsColocatedTravelOnly`, `openColocatedNews`, `clearNewsColocatedFilter`)
- Modify: `src/components/map/hooks/useDistrictInteractions.ts:660-715, 800-835, 1050-1115, 1245-1265, 1315-1335`
- Test: `tests/unit/tooltip.test.ts`, `tests/unit/mapStore.test.ts`

**Interfaces:**
- Consumes: `colocated_member_ids` property from Task 1; `'news-pins-colocated-alert-pip'` layer from Task 2.
- Produces:
  - `NewsClusterTooltipData.kind?: 'cluster' | 'colocated'` in `src/lib/mapTooltip.ts`.
  - `parseColocatedMemberIds(raw: unknown, fallbackId?: unknown): string[]` exported helper (in `src/components/map/layers/news.ts` or `useDistrictInteractions.ts`) parsing both `string[]` and MapLibre JSON-stringified arrays safely.
  - Store state & actions on `useMapStore`:
    - `newsColocatedFilterIds: string[] | null`
    - `newsColocatedTravelOnly: boolean`
    - `openColocatedNews: (slug: string | null, memberIds: string[], travelOnly: boolean) => void`
    - `clearNewsColocatedFilter: () => void`

- [ ] **Step 1: Write failing unit tests in `tests/unit/tooltip.test.ts` and `tests/unit/mapStore.test.ts`**

1. In `tests/unit/tooltip.test.ts`:
   - Assert `renderNewsClusterTooltip` with `kind: 'colocated'` renders `'Click to view stories at this location'` (EN) / `'এই স্থানের সংবাদগুলো দেখতে ক্লিক করুন'` (BN), while default/`kind: 'cluster'` continues rendering `'Click to expand cluster'`.
   - Assert `parseColocatedMemberIds('["id-1","id-2"]')` returns `['id-1', 'id-2']`, `parseColocatedMemberIds(['id-1'])` returns `['id-1']`, and invalid JSON falls back to `[fallbackId]`.
2. In `tests/unit/mapStore.test.ts`:
   - Assert `openColocatedNews('dhaka', ['a', 'b'], true)` sets `panel.open = true`, `panel.section = 'news'`, `selectedDistrictCode = 'dhaka'`, `newsColocatedFilterIds = ['a', 'b']`, `newsColocatedTravelOnly = true`, and does NOT switch `lens` away from `'travel'`.
   - Assert `selectDistrict`, `closePanel`, `setLens`, and `clearNewsColocatedFilter` reset `newsColocatedFilterIds` to `null` and `newsColocatedTravelOnly` to `false`.

- [ ] **Step 2: Run tests to verify failure**

Run: `bun test tests/unit/tooltip.test.ts tests/unit/mapStore.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement tooltip, store, and interaction fixes**

1. `src/i18n/map.ts`: add `'tooltip.colocatedStories': { en: 'Click to view stories at this location', bn: 'এই স্থানের সংবাদগুলো দেখতে ক্লিক করুন' }`.
2. `src/lib/mapTooltip.ts`: add optional `kind?: 'cluster' | 'colocated'` to `NewsClusterTooltipData`; use `data.kind === 'colocated' ? t('tooltip.colocatedStories', data.language) : t('tooltip.expandCluster', data.language)`.
3. `src/components/map/layers/news.ts`: export `parseColocatedMemberIds(raw: unknown, fallbackId?: unknown): string[]` handling `Array.isArray`, JSON string (`try/catch`), and fallback single ID.
4. `src/store/useMapStore.ts`:
   - Add `newsColocatedFilterIds: string[] | null` (initial `null`), `newsColocatedTravelOnly: boolean` (initial `false`).
   - Add `openColocatedNews(slug, memberIds, travelOnly)`: opens `panel` to `section: 'news'` with `source: 'news'` (keeping current `lens` intact), sets `selectedDistrictCode`/`selectedDistrictPcode` when `slug` is valid, sets `newsColocatedFilterIds: memberIds` and `newsColocatedTravelOnly: travelOnly`, clears selected pin/event fields.
   - Add `clearNewsColocatedFilter: () => set({ newsColocatedFilterIds: null, newsColocatedTravelOnly: false })`.
   - Reset `newsColocatedFilterIds: null, newsColocatedTravelOnly: false` inside `selectDistrict`, `closePanel`, `setLens`, `selectPlace`, `selectTravelPlace`.
5. `src/components/map/hooks/useDistrictInteractions.ts`:
   - Delete lines 803–833 (the copy-pasted `openAlertDetail` click block inside `handleMapMouseMove`).
   - Include `'news-pins-colocated-alert-pip'` alongside `'news-pins-colocated-count'` and `'news-pins-colocated'` in both hover (`newsLayers`) and click (`newsInteractiveLayers`) layer arrays — ordered BEFORE `'news-pins-alert-pip'` so colocated pills take precedence over underlying single pins!
   - On hover of colocated layers (`news-pins-colocated`, `news-pins-colocated-count`, `news-pins-colocated-alert-pip`), pass `kind: 'colocated'` to `renderNewsClusterTooltip`.
   - On click of colocated layers, parse `memberIds = parseColocatedMemberIds(hit.properties?.colocated_member_ids, hit.properties?.id ?? hit.id)`, resolve `slug = districtPcodeToSlug(String(hit.properties?.district_id ?? ''))`, and call `openColocatedNews(slug, memberIds, lensRef.current === 'travel')`.
   - In the selected-district camera `useEffect` (`line 1257`), skip `flyToDistrict` when `useMapStore.getState().newsColocatedFilterIds !== null` so clicking a colocated pill at z11.5+ NEVER zooms back out to z8.8.
   - At lines 1320–1323 (and whenever `activeDevelopingEventId !== null`), clear hover feature-state via `map.setFeatureState({ source: 'news-pins', id: hoveredNewsIdRef.current }, { hover: false })` (wrapped in `try/catch`) before setting `hoveredNewsIdRef.current = null`.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/unit/tooltip.test.ts tests/unit/mapStore.test.ts tests/unit/newsTimeWindow.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/i18n/map.ts src/lib/mapTooltip.ts src/components/map/layers/news.ts src/store/useMapStore.ts src/components/map/hooks/useDistrictInteractions.ts tests/unit/tooltip.test.ts tests/unit/mapStore.test.ts
git commit -m "fix(map): fix colocated pill click/hover UX, remove mousemove alert click bug, and clear hover state"
```

---

### Task 5: `NewsAggregatorTab` Null-Safety, Colocated Scoped List, Category Normalization, `MapKeyV2` Dividers & E2E Overlay List

**Fixes:** Bugs #2 (drawer half), #11, #16, #17 (`MapKeyV2` + `e2e/map-smoke.spec.ts`).

**Files:**
- Modify: `src/components/drawer/NewsAggregatorTab.tsx:225-425`
- Modify: `src/components/hud/MapKeyV2.tsx:85-95, 375-385, 445-455`
- Modify: `e2e/map-smoke.spec.ts:65-80`
- Test: `tests/unit/newsTimeWindow.test.ts`

**Interfaces:**
- Consumes: `newsColocatedFilterIds`, `newsColocatedTravelOnly`, `clearNewsColocatedFilter` from Task 4; `resolveNewsCategory` from `src/components/map/newsIcons.ts`.
- Produces:
  - Exported pure helper `filterDistrictLiveNews(params: { features: NewsPinFeature[]; targetPcode: string | null; timeWindow: NewsTimeWindow | null; colocatedIds: string[] | null; travelOnly: boolean }): NewsPinFeature[]` in `src/components/drawer/NewsAggregatorTab.tsx` (or `src/features/news/`).

- [ ] **Step 1: Write failing unit tests in `tests/unit/newsTimeWindow.test.ts`**

Add tests asserting:
1. `filterDistrictLiveNews` does NOT throw when `features` contains a `National` feature with `district_id: null as unknown as string` and skips it cleanly.
2. When `colocatedIds: ['a', 'b']` and `travelOnly: true`, `filterDistrictLiveNews` returns only matching member IDs with `is_travel_alert === true` (ignoring `timeWindow` in `travelOnly` mode).
3. `normalizeNewsCategoryCounts` / category counting helper rolls unknown category `'sports'` into `'other'` so `'other'` count includes it and filtering by `'other'` matches it.

- [ ] **Step 2: Run tests to verify failure**

Run: `bun test tests/unit/newsTimeWindow.test.ts`
Expected: FAIL (`filterDistrictLiveNews` not exported).

- [ ] **Step 3: Implement drawer, MapKey, and e2e fixes**

1. `src/components/drawer/NewsAggregatorTab.tsx`:
   - Export pure `filterDistrictLiveNews` guarding `f.properties.district_id?.toUpperCase() === target` and `(f.properties.location_precision as string) !== 'National'`, and scoping by `colocatedIds` / `travelOnly` when set.
   - Read `newsColocatedFilterIds`, `newsColocatedTravelOnly`, `travelNewsAlertsSlice`, `clearNewsColocatedFilter` from `useMapStore`. When `newsColocatedTravelOnly` is true, merge `travelNewsAlertsSlice` + `newsDaySlice` features (deduped by `id`) as the input pool.
   - In `LiveNewsDistrictView`:
     - Add `?? NEWS_LOCATION_PRECISION_META.Exact` fallback at line 299.
     - Normalize `resolveNewsCategory(f.properties.category)` in both `options` count aggregation (`lines 234-245`) and `filtered` category matching (`lines 250-255`).
     - When `newsColocatedFilterIds` is non-null, render a compact Broadsheet Ink banner (`Showing N stories at this location` / `এই স্থানের Nটি সংবাদ` + `Show all` button calling `clearNewsColocatedFilter`).
2. `src/components/hud/MapKeyV2.tsx`:
   - Line 88: update stale `"its dots"` comment to reflect Broadsheet Ink pins.
   - Line 379 (Food key): change `isAlertsOn && KEY_BLOCK_DIVIDER` → `(isAlertsOn || isWeatherOn) && KEY_BLOCK_DIVIDER`.
   - Line 448 (Travel key): change `(isAlertsOn || isFoodOn) && KEY_BLOCK_DIVIDER` → `(isAlertsOn || isWeatherOn || isFoodOn) && KEY_BLOCK_DIVIDER`.
3. `e2e/map-smoke.spec.ts`:
   - Lines 67–76: add `'news-pins-colocated'`, `'news-pins-colocated-count'`, `'news-pins-colocated-alert-pip'`, `'news-pins-alert-pip'` to `overlayLayers` in `getDhakaClickPoint`.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/unit/newsTimeWindow.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/drawer/NewsAggregatorTab.tsx src/components/hud/MapKeyV2.tsx e2e/map-smoke.spec.ts tests/unit/newsTimeWindow.test.ts
git commit -m "fix(news): guard null district/precision, normalize categories, scope colocated drawer, and fix MapKey dividers"
```

---

### Task 6: Whole-Branch Verification Gate

**Files:**
- Verify only (no code edits unless a check fails).

- [ ] **Step 1: Run full unit test suite**

Run: `cd /home/bad/Documents/Labs/Hackathon/.worktrees/aparajeyo-bangla-broadsheet-news-pins && bun run test:unit`
Expected: All test files pass, 0 failures.

- [ ] **Step 2: Run TypeScript typecheck and ESLint**

Run: `cd /home/bad/Documents/Labs/Hackathon/.worktrees/aparajeyo-bangla-broadsheet-news-pins && bun run typecheck && npx eslint --max-warnings=0 src/components/map/layers/news.ts src/components/map/layers/index.ts src/components/map/installMapLayers.ts src/components/map/newsIcons.ts src/components/map/hooks/useNewsPinsSync.ts src/components/map/hooks/useDistrictInteractions.ts src/components/map/BangladeshMap.tsx src/components/drawer/NewsAggregatorTab.tsx src/components/hud/MapKeyV2.tsx src/lib/mapTooltip.ts src/i18n/map.ts src/store/useMapStore.ts e2e/map-smoke.spec.ts`
Expected: Both exit 0 with 0 errors and 0 warnings.

- [ ] **Step 3: Check git status**

Run: `cd /home/bad/Documents/Labs/Hackathon/.worktrees/aparajeyo-bangla-broadsheet-news-pins && git status --short && git log --oneline cd8c615..HEAD`
Expected: Only the 4 pre-existing unstaged `public/maplibre/*` files remain dirty, and 5 clean commits sit above `cd8c615`.
