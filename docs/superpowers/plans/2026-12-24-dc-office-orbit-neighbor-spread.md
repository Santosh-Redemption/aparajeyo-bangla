# DC Office Beat Orbit & Co-Located Neighbor Spread Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the approved Unified 3-Tier News map in `aparajeyo-bangla` — anchoring `District-wide` news to each district's DC Office with a Beat Constellation Orbit, keeping unique street pins untouched, separating `2 ≤ N ≤ 6` co-located street/area pins via screen-pixel `icon-offset` with a Soft Halo, and grouping `N > 6` co-located hubs into Mini Beat Orbits.

**Architecture:** All 3 tiers flow through one pure, idempotent GeoJSON preprocessor (`prepareAdaptiveDensityNewsFeatures` in `src/components/map/layers/news.ts`) feeding the existing clustered `news-pins` MapLibre source (`clusterMaxZoom: 10`). Center crests (`dc_office`, `mini_orbit_center`) carry `colocated_count: 0` while orbiting beat nodes carry each beat's exact count so Supercluster `sumCount` and district `newsCount` totals remain exact at every zoom with zero double-counting. Screen-pixel `icon-offset` / `text-offset` data-driven expressions keep geometry pixel-locked across z11–z17 with zero coordinate jitter.

**Tech Stack:** TypeScript, Next.js App Router, MapLibre GL JS (`@maplibre/maplibre-gl-style-spec`), Canvas 2D sprite icons, Zustand (`useMapStore`), Node + `jiti` unit runner (`node:test` + `node:assert/strict`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-dc-office-orbit-neighbor-spread-design.md`

## Global Constraints

- Work exclusively in `/home/bad/Documents/Labs/Hackathon/.worktrees/aparajeyo-bangla-broadsheet-news-pins` on branch `feat/broadsheet-news-pins`.
- Do NOT touch or commit the 4 unstaged `public/maplibre/*` files.
- `bun` is not installed in this environment; run unit tests via `node` + `jiti` (`jsx: true`) matching the existing test harness, plus `npx tsc --noEmit` and `npx eslint --max-warnings=0` on all touched files.
- Every MapLibre layer spec MUST pass `@maplibre/maplibre-gl-style-spec` `validateStyleMin` for both `'light'` and `'dark'` themes (flat `'all'` filters; no `feature-state` in layout properties; typed `['array', 'number', 2, ['get', ...]]` for data-driven offsets).
- Never mutate `Exact` or `Upazila` feature `geometry.coordinates` — screen-pixel `icon-offset` only.
- Never use `innerHTML` in `src/lib/mapTooltip.ts` (strictly `textContent` / DOM nodes).
- Preserve `SelectionSource` union in `src/store/useMapStore.ts`.
- All new copy in `src/i18n/map.ts` MUST provide both `en` and `bn` strings.

## Review Focus

- **Zero double-counting in Supercluster `sumCount` and district `newsCount`:** A 50-story Dhaka `District-wide` group emits 1 `dc_office` center (`colocated_count: 0`) + 7 `dc_orbit_beat` nodes (`24+14+4+3+3+1+1 = 50`). Both `coalesce(colocated_count, 1)` in Supercluster AND `applyNewsCountsToCentroids`/`applyNewsCountsToDistricts` MUST treat explicit `0` as `0` (NOT `1`), yielding exact total `50` (pinned in Task 2).
- **1-beat quiet day (e.g. Dec 24 Dhaka: 5 `economy` stories):** Must NOT draw an empty dashed ring (`orbit_ring_radius: 0`); must place the single beat diamond cleanly tethered to the right (`[40, -6]` CSS px) beside the DC Office crest (pinned in Task 2).
- **Idempotency on theme switch (`getPreparedNewsPinsData`):** Running `prepareAdaptiveDensityNewsFeatures` a second time on already-prepared output containing `dc_office`, `dc_orbit_beat`, `mini_orbit_center`, `mini_orbit_beat`, and spread `pin` features MUST return the exact same feature count, offsets, and counts without re-grouping or drifting (pinned in Task 2).
- **`Exact` teardrop anchor alignment in separated neighbor groups (`2 ≤ N ≤ 6`):** Unique `Exact` pins (`spread_group_size === 1`) keep `icon_offset: [0, 9.5]` (tip on geo-coord); spread `Exact` pins (`2 ≤ N ≤ 6`) center their visual head symmetrically inside the Soft Halo (`icon_offset: [dx, 29 + dy]`, `alert_pip_offset: [10.5 + dx, -10 + dy]`), and `spread_halo_radius` is non-zero ONLY on slot `0` (pinned in Task 2 & Task 3).
- **Clicking a DC Office beat diamond or Mini Orbit beat diamond opens the drawer pre-filtered to that beat without zooming out:** Must preserve current zoom (`z ≥ 11`), filter to the beat's `memberIds` AND initialize `LiveNewsDistrictView`'s category filter to that beat (`newsColocatedCategory`), and respect Travel lens `travelOnly` (pinned in Task 4 & Task 5).

---

### Task 1: 64-District DC Office Lookup & Canvas 2D Civic Crest + Orbit Badge Icons

**Files:**
- Create: `src/lib/districtOfficeCoords.ts`
- Modify: `src/components/map/newsIcons.ts`
- Test: `tests/unit/newsIcons.test.ts`

**Interfaces:**
- Consumes: `DISTRICT_SLUG_TO_PCODE`, `districtPcodeToSlug` from `src/lib/districtPcodes.ts`; `NEWS_PIN_PALETTE`, `Theme` from `src/components/map/newsIcons.ts`.
- Produces:
  - In `src/lib/districtOfficeCoords.ts`:
    - `DISTRICT_OFFICE_COORDS: Readonly<Record<string, readonly [number, number]>>` — verified real `[lng, lat]` coordinates for Bangladesh DC Offices (including all 8 divisional HQs + major districts, with Dhaka at `[90.4111, 23.7104]`, Chattogram `[91.8325, 22.3384]`, Sylhet `[91.8697, 24.8949]`, Rajshahi `[88.5877, 24.3745]`, Khulna `[89.5644, 22.8158]`, Barishal `[90.3696, 22.7010]`, Rangpur `[89.2508, 25.7439]`, Mymensingh `[90.4073, 24.7471]`, Gazipur `[90.4226, 23.9999]`, Narayanganj `[90.5000, 23.6238]`, Cumilla `[91.1809, 23.4607]`, Cox's Bazar `[91.9781, 21.4395]`, Bogra `[89.3711, 24.8481]`, Jessore `[89.2108, 23.1697]`, Dinajpur `[88.6378, 25.6279]`, Tangail `[89.9167, 24.2513]`, Faridpur `[89.8406, 23.6070]`, Pabna `[89.2372, 24.0064]`, Noakhali `[91.0973, 22.8724]`, Manikganj `[90.0018, 23.8617]`, Munshiganj `[90.5305, 23.5422]`, Narsingdi `[90.7177, 23.9229]`, etc.).
    - `getDistrictOfficeCoord(districtId: string | null | undefined, fallback: readonly [number, number]): [number, number]`
    - `getDistrictOfficeLabels(districtId: string | null | undefined): { en: string; bn: string; shortEn: string; shortBn: string }` — returns e.g. `{ en: 'DC OFFICE · DHAKA', bn: 'জেলা প্রশাসকের কার্যালয় · ঢাকা', shortEn: 'Dhaka DC Office', shortBn: 'ঢাকা জেলা প্রশাসকের কার্যালয়' }`, falling back cleanly to `'DC OFFICE'` / `'জেলা প্রশাসকের কার্যালয়'` if unmapped.
  - In `src/components/map/newsIcons.ts`:
    - `getNewsDcOfficeImageId(theme: Theme): string` → `` `news-dc-office-${theme}` ``
    - `getNewsOrbitBadgeImageId(theme: Theme): string` → `` `news-orbit-badge-${theme}` ``
    - `registerNewsMapIcons(map, theme)` registers both new icons at `pixelRatio: 2` (`88×88` DC Office columned pediment crest with Broadsheet Ink body, crisp rim, warm gold collectorate inner frame `#8d7a5e`/`#c9a875`; `48×30` dark Broadsheet Ink count pill with crisp rim).

- [ ] **Step 1: Write failing unit tests in `tests/unit/newsIcons.test.ts`**

Add tests asserting:
1. `getDistrictOfficeCoord('BD3026', [90, 23])` returns `[90.4111, 23.7104]`; unknown pcode `'BD9999'` returns fallback `[90, 23]` (new array copy).
2. `getDistrictOfficeLabels('BD3026')` returns `{ en: 'DC OFFICE · DHAKA', bn: 'জেলা প্রশাসকের কার্যালয় · ঢাকা', ... }`, and unknown pcode falls back cleanly without throwing.
3. Every key in `DISTRICT_OFFICE_COORDS` exists in `DISTRICT_SLUG_TO_PCODE` and has valid Bangladesh bounds (`lng` 88–93, `lat` 20.5–26.8).
4. `getNewsDcOfficeImageId('light') === 'news-dc-office-light'`, `getNewsOrbitBadgeImageId('dark') === 'news-orbit-badge-dark'`.
5. `registerNewsMapIcons` adds `'news-dc-office-light'` and `'news-orbit-badge-light'` (verify via existing mock map helper or SSR-safe check).

- [ ] **Step 2: Run tests to verify failure**

Run: `node` + `jiti` on `tests/unit/newsIcons.test.ts`
Expected: FAIL (`districtOfficeCoords` module and new icon ID helpers not defined).

- [ ] **Step 3: Implement `src/lib/districtOfficeCoords.ts` and new icon bakers in `src/components/map/newsIcons.ts`**

1. Create `src/lib/districtOfficeCoords.ts` with `DISTRICT_OFFICE_COORDS`, `DISTRICT_OFFICE_NAMES_BN` (bilingual district names for all 64 slugs), `getDistrictOfficeCoord`, and `getDistrictOfficeLabels`.
2. In `src/components/map/newsIcons.ts`:
   - Export `getNewsDcOfficeImageId(theme)` and `getNewsOrbitBadgeImageId(theme)`.
   - Add `drawDcOfficeCrest(theme)` (`88×88` canvas, `pixelRatio: 2`): rounded ink square (`x: 16, y: 16, size: 56, r: 12`), elevation shadow, crisp outer rim (`palette.rim`, `lineWidth: 4`), warm inner hairline frame (`#8d7a5e` light / `#c9a875` dark), centered 4-pillar pediment collectorate silhouette in paper/ink contrast.
   - Add `drawOrbitBadgePill(theme)` (`48×30` canvas, `pixelRatio: 2`): capsule pill (`x: 4, y: 3, w: 40, h: 24, r: 12`) in Broadsheet Ink (`#172026` light / `#f4f1ea` dark) with crisp 3px rim.
   - Register both in `registerNewsMapIcons(map, theme)` guarded by `map.hasImage`.

- [ ] **Step 4: Run tests, typecheck & lint**

Run: `tests/unit/newsIcons.test.ts`, `npx tsc --noEmit`, `npx eslint --max-warnings=0 src/lib/districtOfficeCoords.ts src/components/map/newsIcons.ts`
Expected: PASS, 0 errors, 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add src/lib/districtOfficeCoords.ts src/components/map/newsIcons.ts tests/unit/newsIcons.test.ts
git commit -m "feat(news): add DC Office coordinates lookup and Canvas 2D civic crest + orbit badge icons"
```

---

### Task 2: Unified 3-Tier Preprocessor (`prepareAdaptiveDensityNewsFeatures`) & Exact Zero-Double-Count Math

**Files:**
- Modify: `src/components/map/layers/news.ts` (preprocessing, `buildColocatedMemberRepMap`, `computeNewsCountsByDistrictSlug`, `applyNewsCountsToCentroids`, `applyNewsCountsToDistricts`)
- Modify: `src/components/map/installMapLayers.ts` (`getPreparedNewsPinsData`)
- Test: `tests/unit/newsTimeWindow.test.ts`

**Interfaces:**
- Consumes: `getDistrictOfficeCoord`, `getDistrictOfficeLabels` from Task 1.
- Produces (feature properties stamped by `prepareAdaptiveDensityNewsFeatures`):
  - `news_node_kind: 'pin' | 'dc_office' | 'dc_orbit_beat' | 'mini_orbit_center' | 'mini_orbit_beat'`
  - **Tier 1 (`District-wide`):**
    - `dc_office`: coordinates = `getDistrictOfficeCoord(districtId, meanCoord)`, `colocated_count: 0`, `orbit_total_count: N`, `orbit_ring_radius: beats.length > 1 ? 46 : 0`, `dc_label_en`, `dc_label_bn`, `colocated_member_ids: allIds`, `has_travel_alert`, `density_scale: 1`.
    - `dc_orbit_beat`: same coordinates, `id: "dc-orbit:${districtId}:${cat}"`, `category: cat`, `colocated_count: beatCount`, `colocated_member_ids: beatIds`, `has_travel_alert: beatHasAlert`, `orbit_icon_offset: [dx / 0.85, dy / 0.85]` (for `icon-size: 0.85`), `orbit_badge_offset: [dx + 11, dy - 11]`, `orbit_text_offset: [(dx + 11) / 9.5, (dy - 11) / 9.5]`, `orbit_alert_offset: [dx - 10, dy - 10]`, `density_scale: 1`. For `beats.length === 1` (quiet day), `(dx, dy) = (40, -6)`; for `beats.length >= 2`, polar circle `R = 46` CSS px starting at `-Math.PI / 2`.
  - **Tier 2 (`Exact` / `Upazila` / fallback, `N = 1`):**
    - `news_node_kind: 'pin'`, `colocated_count: 1`, `spread_group_size: 1`, `spread_halo_radius: 0`, `icon_offset: precision === 'Exact' ? [0, 9.5] : [0, 0]`, `alert_pip_offset: precision === 'Exact' ? [10.5, -29.5] : [12.5, -12.5]`, `density_scale` from neighbor proximity.
  - **Tier 3a (`2 ≤ N ≤ 6` co-located non-District-wide):**
    - All `N` stories kept as individual `news_node_kind: 'pin'` features at their **original unchanged `[lng, lat]`**, sorted by priority (`high` → `std` → `quiet`) then `id`:
      - Radius `R = N === 2 ? 17 : N === 3 ? 20 : N <= 5 ? 24 : 27` CSS px, `θ_i = -Math.PI / 2 + (i * 2 * Math.PI) / N`, `(dx, dy) = (round(cos*R), round(sin*R))`.
      - `density_scale = N <= 3 ? 0.84 : N <= 5 ? 0.78 : 0.74`.
      - `Exact`: `icon_offset = [dx, 29 + dy]`, `alert_pip_offset = [10.5 + dx, -10 + dy]`.
      - `Upazila`/fallback: `icon_offset = [dx, dy]`, `alert_pip_offset = [12.5 + dx, -12.5 + dy]`.
      - `spread_group_size: N`, `spread_halo_radius: i === 0 ? R + 17 : 0`, `colocated_count: 1`, `colocated_member_ids: [storyId]`.
  - **Tier 3b (`N > 6` co-located non-District-wide — Mini Beat Orbit):**
    - `mini_orbit_center`: coordinates = average of group, `colocated_count: 0`, `orbit_total_count: N`, `orbit_ring_radius: beats.length > 1 ? 34 : 0`, `colocated_member_ids: allIds`, `has_travel_alert`, `density_scale: 1`.
    - `mini_orbit_beat`: same coordinates, `id: "mini-orbit:${repId}:${cat}"`, `category: cat`, `colocated_count: beatCount`, `colocated_member_ids: beatIds`, `has_travel_alert: beatHasAlert`, `orbit_icon_offset: [dx / 0.78, dy / 0.78]` (for `icon-size: 0.78`), `orbit_badge_offset: [dx + 10, dy - 10]`, `orbit_text_offset: [(dx + 10) / 9, (dy - 10) / 9]`, `orbit_alert_offset: [dx - 9, dy - 9]`, `density_scale: 1`. For `beats.length === 1`, `(dx, dy) = (28, -4)`; for `beats.length >= 2`, `R = 34` CSS px.
  - `buildColocatedMemberRepMap(fc)`: maps each story ID in `dc_orbit_beat`/`mini_orbit_beat` to its beat node ID (or `pin` ID to itself).
  - `computeNewsCountsByDistrictSlug` (used by `applyNewsCountsToCentroids` & `applyNewsCountsToDistricts`): uses `colocated_count !== undefined ? Math.max(0, Number(colocated_count)) : 1` so `dc_office` and `mini_orbit_center` (`colocated_count: 0`) never double-count!

- [ ] **Step 1: Write failing unit tests in `tests/unit/newsTimeWindow.test.ts`**

Add/update tests asserting:
1. **Tier 1 Busy Day (50 `District-wide` Dhaka stories across 7 beats):** emits 1 `dc_office` (`colocated_count: 0`, `orbit_total_count: 50`, `orbit_ring_radius: 46`, coords `[90.4111, 23.7104]`, `dc_label_en: 'DC OFFICE · DHAKA'`) + 7 `dc_orbit_beat` nodes whose `colocated_count` values sum to `50` (and `applyNewsCountsToCentroids` + `applyNewsCountsToDistricts` count exactly `50`, NOT `51`!).
2. **Tier 1 Quiet Day (5 `District-wide` Dhaka stories, 1 beat `economy`):** emits 1 `dc_office` with `orbit_ring_radius: 0` + 1 `dc_orbit_beat` tethered at `[40 / 0.85, -6 / 0.85]`.
3. **Tier 3a Neighbor Spread (`N = 3` Dhanmondi `Exact` stories at identical coord):** preserves all 3 individual features with **unchanged `[lng, lat]`**, `news_node_kind: 'pin'`, `spread_group_size: 3`, distinct `icon_offset` values (`[dx, 29 + dy]`), `spread_halo_radius > 0` ONLY on index `0` (0 on indices 1 and 2), and `applyNewsCountsToDistricts` counts `3`.
4. **Tier 3b Mini Beat Orbit (`N = 8` Mohammadpur `Upazila` stories across 4 beats):** emits 1 `mini_orbit_center` (`colocated_count: 0`, `orbit_total_count: 8`, `orbit_ring_radius: 34`) + 4 `mini_orbit_beat` nodes summing to `8`.
5. **Idempotency:** Calling `prepareAdaptiveDensityNewsFeatures` twice (and `buildTransformedStyle` on prepared data) returns identical feature count, `orbit_total_count`, `colocated_count`, and offsets.
6. **Supercluster `sumCount` evaluation:** Using `@maplibre/maplibre-gl-style-spec` `createExpression` on `['coalesce', ['get', 'colocated_count'], 1]`, confirm `dc_office` (`0`) + 7 beats (`24+14+4+3+3+1+1`) evaluates to exactly `50`.

- [ ] **Step 2: Run tests to verify failure**

Run: `node` + `jiti` on `tests/unit/newsTimeWindow.test.ts`
Expected: FAIL on new 3-tier assertions.

- [ ] **Step 3: Implement 3-tier preprocessor & count math in `src/components/map/layers/news.ts` and `src/components/map/installMapLayers.ts`**

1. Update `prepareAdaptiveDensityNewsFeatures` in `src/components/map/layers/news.ts`:
   - Early idempotency guard: if every non-National Point feature already carries `'news_node_kind'` in `properties`, return `{ ...fc, features: fc.features.filter(...) }` untouched.
   - Partition valid localized Point features into `districtWideByDistrict` (`location_precision === 'District-wide'`) vs `streetOrArea` (`Exact`, `Upazila`, fallback).
   - Emit Tier 1 (`dc_office` + `dc_orbit_beat`) per district with `District-wide` stories.
   - Deterministically sort `streetOrArea` by `id` and group within `EXACT_COLLISION_DEG` + matching `district_id`:
     - `N === 1`: Tier 2 single pin (`spread_group_size: 1`, `spread_halo_radius: 0`, base offsets, adaptive `density_scale` computed against distinct group anchors).
     - `2 <= N <= 6`: Tier 3a individual neighbor pins with screen-pixel offsets + single Soft Halo on slot `0`.
     - `N > 6`: Tier 3b `mini_orbit_center` + `mini_orbit_beat` nodes.
2. Update `computeNewsCountsByDistrictSlug` so explicit `colocated_count: 0` contributes `0` (`rawColocated !== undefined ? Math.max(0, Number(rawColocated)) : 1`).
3. Update `getPreparedNewsPinsData` in `src/components/map/installMapLayers.ts` to check `'news_node_kind' in props` (and no `'National'` feature) before skipping prep.

- [ ] **Step 4: Run tests, typecheck & lint**

Run: `tests/unit/newsTimeWindow.test.ts`, `npx tsc --noEmit`, `npx eslint --max-warnings=0 src/components/map/layers/news.ts src/components/map/installMapLayers.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/map/layers/news.ts src/components/map/installMapLayers.ts tests/unit/newsTimeWindow.test.ts
git commit -m "feat(news): implement 3-tier DC Office orbit, <=6 screen-pixel neighbor spread, and >6 mini beat orbit prep"
```

---

### Task 3: MapLibre Layer Specs for Soft Halo, Orbit Ring, Beat Diamonds, Count Badges, DC Office Crest & Data-Driven Offsets

**Files:**
- Modify: `src/components/map/layers/news.ts` (`NEWS_PIN_LAYER_IDS`, `getNewsLayerFilters`, `buildNewsLayers`)
- Modify: `src/components/map/installMapLayers.ts` (`syncMapLayerState`)
- Test: `tests/unit/newsTimeWindow.test.ts`, `tests/unit/travelUi.test.ts`

**Interfaces:**
- Consumes: Task 1 icons (`getNewsDcOfficeImageId`, `getNewsOrbitBadgeImageId`) and Task 2 feature properties (`news_node_kind`, `spread_halo_radius`, `orbit_ring_radius`, `icon_offset`, `alert_pip_offset`, `orbit_icon_offset`, `orbit_badge_offset`, `orbit_text_offset`, `orbit_alert_offset`, `dc_label_en`, `dc_label_bn`, `orbit_total_count`).
- Produces:
  - Updated `NEWS_PIN_LAYER_IDS` in exact z-order:
    1. `'news-clusters'`
    2. `'news-cluster-count'`
    3. `'news-pins-spread-halo'` (Soft Halo behind `N = 2..6` neighbor pins)
    4. `'news-pins-orbit-ring'` (Soft orbital ring behind DC Office `46px` & Mini Orbit `34px`)
    5. `'news-pins-selected-halo'`
    6. `'news-pins-district'` (backward-compatible raw single District-wide pin if any)
    7. `'news-pins-upazila'` (data-driven `icon-offset`)
    8. `'news-pins-exact'` (`icon-anchor: 'bottom'`, data-driven `icon-offset`)
    9. `'news-pins-alert-pip'` (data-driven `icon-offset` reading `alert_pip_offset`)
    10. `'news-pins-orbit-beat'` (`dc_orbit_beat` & `mini_orbit_beat` diamonds)
    11. `'news-pins-orbit-count'` (Broadsheet Ink count badge pill + number on top-right of each beat diamond)
    12. `'news-pins-orbit-alert-pip'` (travel alert pip on orbit beat diamonds with `has_travel_alert === true`)
    13. `'news-pins-mini-orbit-center'` (dark center circle for `N > 6` Mini Beat Orbit)
    14. `'news-pins-mini-orbit-center-count'` (count text inside Mini Beat Orbit center)
    15. `'news-pins-dc-office'` (DC Office pediment crest + bilingual label)
    16. `'news-pins-dc-office-count'` (total count badge pill on top-right of DC Office crest)
    17. `'news-pins-label'` (headlines at `z11.5+` for isolated `spread_group_size === 1` pins only)
  - Note: removes legacy `news-pins-colocated`, `news-pins-colocated-count`, `news-pins-colocated-alert-pip` layers (fully superseded by Neighbor Spread + Mini Beat Orbit + DC Office Orbit!).

- [ ] **Step 1: Write failing unit tests in `tests/unit/newsTimeWindow.test.ts`**

Add/update tests asserting:
1. `buildNewsLayers` emits all new layers (`news-pins-spread-halo`, `news-pins-orbit-ring`, `news-pins-orbit-beat`, `news-pins-orbit-count`, `news-pins-orbit-alert-pip`, `news-pins-mini-orbit-center`, `news-pins-mini-orbit-center-count`, `news-pins-dc-office`, `news-pins-dc-office-count`) in canonical z-order.
2. `news-pins-exact`, `news-pins-upazila`, and `news-pins-alert-pip` use data-driven `['coalesce', ['array', 'number', 2, ['get', ...]], ...]` `icon-offset` expressions.
3. `news-pins-label` filters to `spread_group_size === 1` (single isolated pins only).
4. `validateStyleMin` passes with **0 errors** for both `'light'` and `'dark'` styles (including `NEWS_CLUSTER_SOURCE_OPTIONS`, all `buildAllMapLayers(ctx)` layers, and `travelShowNewsAlerts: true`).
5. `tests/unit/travelUi.test.ts` continues passing (`coRenderFilters.exact` retains `['==', ['get', 'is_travel_alert'], true]`).
6. `syncMapLayerState` updates filters, `icon-image`, `text-field` (language switch EN↔BN on `news-pins-dc-office`), theme paint colors, and `developingEventActive` dim opacity on every new layer!

- [ ] **Step 2: Run tests to verify failure**

Run: `tests/unit/newsTimeWindow.test.ts` and `tests/unit/travelUi.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement new MapLibre layer specs in `src/components/map/layers/news.ts` and sync in `src/components/map/installMapLayers.ts`**

1. In `src/components/map/layers/news.ts`:
   - Update `NEWS_PIN_LAYER_IDS` to the 17 layers above.
   - Update `getNewsLayerFilters`:
     - `singlePinPredicates`: requires `['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin']` (and keeps `['==', ['get', 'is_travel_alert'], true]` when `travelAlertsOnly` is true so `travelUi.test.ts` stays green!).
     - Add `spreadHalo`: `['all', ...singlePinPredicates, ['>', ['coalesce', ['get', 'spread_halo_radius'], 0], 0]]`.
     - Add `orbitRing`: `['all', ...orbitBasePredicates, ['>', ['coalesce', ['get', 'orbit_ring_radius'], 0], 0]]`.
     - Add `orbitBeat`: `['all', ...orbitBasePredicates, ['in', ['get', 'news_node_kind'], ['literal', ['dc_orbit_beat', 'mini_orbit_beat']]]]`.
     - Add `orbitAlertPip`: `['all', ...orbitBasePredicates, ['in', ['get', 'news_node_kind'], ['literal', ['dc_orbit_beat', 'mini_orbit_beat']]], ['==', ['get', 'has_travel_alert'], true]]`.
     - Add `miniOrbitCenter`: `['all', ...orbitBasePredicates, ['==', ['get', 'news_node_kind'], 'mini_orbit_center']]`.
     - Add `dcOffice`: `['all', ...orbitBasePredicates, ['==', ['get', 'news_node_kind'], 'dc_office']]`.
     - Update `label`: `['all', ...singlePinPredicates, ['==', ['coalesce', ['get', 'spread_group_size'], 1], 1]]`.
   - Build all 17 layers in `buildNewsLayers(ctx)` with crisp Broadsheet Ink light/dark styling and `icon-allow-overlap: true` / `text-allow-overlap: true` on orbit badges and centers.
2. In `src/components/map/installMapLayers.ts`:
   - Sync filters, icons (`getNewsDcOfficeImageId`, `getNewsOrbitBadgeImageId`, `buildNewsPinIconImageExpression('District-wide', ctx.theme)`), bilingual `dc_label_bn`/`dc_label_en` text-field, theme colors, and `eventDimFactor` opacity on every new layer in `syncMapLayerState`.

- [ ] **Step 4: Run tests, typecheck & lint**

Run: `tests/unit/newsTimeWindow.test.ts`, `tests/unit/travelUi.test.ts`, `tests/unit/registry.test.ts`, `npx tsc --noEmit`, `npx eslint --max-warnings=0 src/components/map/layers/news.ts src/components/map/installMapLayers.ts`
Expected: PASS (0 errors, `validateStyleMin` clean light & dark).

- [ ] **Step 5: Commit**

```bash
git add src/components/map/layers/news.ts src/components/map/installMapLayers.ts tests/unit/newsTimeWindow.test.ts
git commit -m "feat(map): add MapLibre layers for DC Office orbit, Soft Halo neighbor spread, and Mini Beat Orbit"
```

---

### Task 4: Interactive Click/Hover, Bilingual Tooltips & Beat-Filtered Store Action

**Files:**
- Modify: `src/i18n/map.ts` (add bilingual tooltip copy for DC Office, Orbit Beat, Mini Orbit, and fix BN `"ক্লাস্টার"` wording for colocated/area digests)
- Modify: `src/lib/mapTooltip.ts` (support `kind: 'cluster' | 'colocated' | 'dc_office' | 'orbit_beat'`, optional `title`/`subtitle` via `textContent` only)
- Modify: `src/store/useMapStore.ts` (extend `openColocatedNews` with optional `opts?: { initialCategory?: ContractNewsCategory | 'all'; scopeLabel?: string | null }`, store `newsColocatedCategory` & `newsColocatedLabel`)
- Modify: `src/components/map/hooks/useDistrictInteractions.ts` (hit-test new layers in priority order; wire hover tooltips + click handlers for DC Office, Orbit Beats, Mini Orbit center, and individual separated neighbor pins)
- Test: `tests/unit/tooltip.test.ts`, `tests/unit/mapStore.test.ts`

**Interfaces:**
- Consumes: Task 3 layer IDs (`news-pins-dc-office`, `news-pins-dc-office-count`, `news-pins-orbit-beat`, `news-pins-orbit-count`, `news-pins-orbit-alert-pip`, `news-pins-mini-orbit-center`, `news-pins-mini-orbit-center-count`).
- Produces:
  - Store state on `useMapStore`: `newsColocatedCategory: ContractNewsCategory | 'all'` (initial `'all'`), `newsColocatedLabel: string | null` (initial `null`), reset in `clearNewsColocatedFilter`, `selectDistrict`, `closePanel`, `setLens`, `selectPlace`, `selectTravelPlace`.
  - Updated `openColocatedNews(slug, memberIds, travelOnly, opts?: { initialCategory?: ContractNewsCategory | 'all'; scopeLabel?: string | null })`.

- [ ] **Step 1: Write failing unit tests in `tests/unit/tooltip.test.ts` and `tests/unit/mapStore.test.ts`**

1. In `tests/unit/tooltip.test.ts`:
   - Assert `renderNewsClusterTooltip` with `kind: 'colocated'` in BN does NOT contain `'ক্লাস্টার'` (renders `'৫টি সংবাদ'` instead).
   - Assert `kind: 'dc_office'` renders title (`'DC Office · Dhaka'`) + count + `'Click to view District-wide stories'` (EN & BN).
   - Assert `kind: 'orbit_beat'` renders beat title (`'Dhaka · Crime'`) + count + `'Click to filter this beat'` (EN & BN).
2. In `tests/unit/mapStore.test.ts`:
   - Assert `openColocatedNews('dhaka', ['a', 'b'], false, { initialCategory: 'crime', scopeLabel: 'DC Office · Dhaka' })` sets `newsColocatedCategory === 'crime'` and `newsColocatedLabel === 'DC Office · Dhaka'`, and `clearNewsColocatedFilter()` resets both to `'all'` and `null`.

- [ ] **Step 2: Run tests to verify failure**

Run: `tests/unit/tooltip.test.ts` and `tests/unit/mapStore.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement i18n, tooltip, store, and map interaction handlers**

1. `src/i18n/map.ts`: add bilingual keys:
   - `'tooltip.dcOfficeHint'`: `{ en: 'Click to view District-wide stories', bn: 'জেলা-ব্যাপী সংবাদ দেখতে ক্লিক করুন' }`
   - `'tooltip.orbitBeatHint'`: `{ en: 'Click to view this beat', bn: 'এই ক্যাটাগরির সংবাদ দেখতে ক্লিক করুন' }`
2. `src/lib/mapTooltip.ts`: extend `NewsClusterTooltipData` with `kind?: 'cluster' | 'colocated' | 'dc_office' | 'orbit_beat'` and `title?: string`; keep strictly `textContent`; fix BN non-cluster count text (`${count}টি সংবাদ` instead of `${count}টি সংবাদ ক্লাস্টার`).
3. `src/store/useMapStore.ts`: add `newsColocatedCategory` and `newsColocatedLabel` state + support in `openColocatedNews` + reset in `clearNewsColocatedFilter` and navigation resets.
4. `src/components/map/hooks/useDistrictInteractions.ts`:
   - Update hover (`newsLayers`) and click (`newsInteractiveLayers`) lists to replace removed `news-pins-colocated*` with the new interactive layers in top-down z-order:
     `['news-pins-dc-office-count', 'news-pins-dc-office', 'news-pins-mini-orbit-center-count', 'news-pins-mini-orbit-center', 'news-pins-orbit-alert-pip', 'news-pins-orbit-count', 'news-pins-orbit-beat', 'news-pins-alert-pip', 'news-pins-exact', 'news-pins-upazila', 'news-pins-district', 'news-clusters']`
   - Hovering `news-pins-dc-office*` renders `kind: 'dc_office'` with localized `dc_label_en`/`dc_label_bn` and `orbit_total_count`.
   - Hovering `news-pins-orbit-*` renders `kind: 'orbit_beat'` with localized beat label and `colocated_count`.
   - Hovering `news-pins-mini-orbit-center*` renders `kind: 'colocated'` with `orbit_total_count`.
   - Clicking `news-pins-dc-office*` calls `openColocatedNews(slug, memberIds, isTravel, { initialCategory: 'all', scopeLabel })`.
   - Clicking `news-pins-orbit-*` calls `openColocatedNews(slug, memberIds, isTravel, { initialCategory: beatCat, scopeLabel })`.
   - Clicking `news-pins-mini-orbit-center*` calls `openColocatedNews(slug, memberIds, isTravel, { initialCategory: 'all' })`.
   - Clicking any separated neighbor pin (`news-pins-exact` / `news-pins-upazila`) falls straight through to `openNewsPin(pinId, coords)` (or `openCoRenderedTravelAlertPin` in Travel lens)!

- [ ] **Step 4: Run tests, typecheck & lint**

Run: `tests/unit/tooltip.test.ts`, `tests/unit/mapStore.test.ts`, `npx tsc --noEmit`, `npx eslint --max-warnings=0 src/i18n/map.ts src/lib/mapTooltip.ts src/store/useMapStore.ts src/components/map/hooks/useDistrictInteractions.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/i18n/map.ts src/lib/mapTooltip.ts src/store/useMapStore.ts src/components/map/hooks/useDistrictInteractions.ts tests/unit/tooltip.test.ts tests/unit/mapStore.test.ts
git commit -m "feat(map): wire DC Office and Beat Orbit click/hover interactions and beat-filtered drawer state"
```

---

### Task 5: Drawer Beat Pre-Filter Sync, MapKeyV2 DC Office Legend & E2E Overlay List

**Files:**
- Modify: `src/components/drawer/NewsAggregatorTab.tsx` (sync `selectedCategory` with `newsColocatedCategory` and display `newsColocatedLabel` in the scoped Broadsheet Ink banner)
- Modify: `src/components/hud/MapKeyV2.tsx` (update News key to show DC Office crest for `District-wide` + Beat Orbit swatch)
- Modify: `src/i18n/map.ts` (add `'news.key.dcOffice'` bilingual label if needed)
- Modify: `e2e/map-smoke.spec.ts` (update `overlayLayers` in `getDhakaClickPoint` to match new layer IDs)
- Test: `tests/unit/newsTimeWindow.test.ts`

**Interfaces:**
- Consumes: `newsColocatedCategory`, `newsColocatedLabel` from Task 4.

- [ ] **Step 1: Write failing unit test in `tests/unit/newsTimeWindow.test.ts`**

Add test verifying `filterDistrictLiveNews` + `filterNewsByNormalizedCategory` returns only matching `crime` stories when scoped to a DC Office `crime` beat's `colocatedIds` + `initialCategory: 'crime'`.

- [ ] **Step 2: Run test to verify baseline / failure**

Run: `tests/unit/newsTimeWindow.test.ts`

- [ ] **Step 3: Implement drawer, MapKeyV2, and e2e updates**

1. `src/components/drawer/NewsAggregatorTab.tsx`:
   - Read `newsColocatedCategory` and `newsColocatedLabel` from `useMapStore`.
   - Sync `LiveNewsDistrictView` local `selectedCategory` whenever `newsColocatedCategory` or `newsColocatedFilterIds` changes (so clicking a `Crime (4)` beat diamond lands with `Crime` active, and clicking `Show all` resets back to `'all'`).
   - Show `newsColocatedLabel` (e.g. `"DC Office · Dhaka · 4 stories"`) in the scoped Broadsheet Ink banner when set.
2. `src/components/hud/MapKeyV2.tsx` + `src/i18n/map.ts`:
   - Add `'news.key.dcOffice': { en: 'DC Office (district-wide)', bn: 'জেলা প্রশাসকের কার্যালয় (জেলা-ব্যাপী)' }`.
   - Update the `District-wide` row in the News Map Key to show the architectural DC Office crest icon alongside the beat diamond explanation.
3. `e2e/map-smoke.spec.ts`:
   - Replace removed `'news-pins-colocated*'` IDs in `getDhakaClickPoint` `overlayLayers` with `'news-pins-dc-office'`, `'news-pins-dc-office-count'`, `'news-pins-orbit-beat'`, `'news-pins-orbit-count'`, `'news-pins-mini-orbit-center'`, `'news-pins-mini-orbit-center-count'`.

- [ ] **Step 4: Run tests, typecheck & lint**

Run: `tests/unit/newsTimeWindow.test.ts`, `npx tsc --noEmit`, `npx eslint --max-warnings=0 src/components/drawer/NewsAggregatorTab.tsx src/components/hud/MapKeyV2.tsx src/i18n/map.ts e2e/map-smoke.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/drawer/NewsAggregatorTab.tsx src/components/hud/MapKeyV2.tsx src/i18n/map.ts e2e/map-smoke.spec.ts tests/unit/newsTimeWindow.test.ts
git commit -m "feat(news): sync beat-filtered drawer banner, update MapKeyV2 DC Office legend, and update e2e layers"
```

---

### Task 6: Whole-Branch Verification Gate + Live Chromium Visual Smoke Check

**Files:**
- Verify only (no edits unless a gate fails).

- [ ] **Step 1: Run full unit test suite (all 30 files)**

Run: all `tests/unit/*.test.ts` via `node` + `jiti` (`jsx: true`).
Expected: `30/30` files pass, `0` failures.

- [ ] **Step 2: Run TypeScript typecheck & ESLint (`--max-warnings=0`)**

Run: `npx tsc --noEmit` and `npx eslint --max-warnings=0` on every file modified in Tasks 1–5.
Expected: exit 0, 0 errors, 0 warnings.

- [ ] **Step 3: Live headless Chromium visual verification on `http://localhost:3000/?lens=news`**

Navigate to `http://localhost:3000/?lens=news&date=2026-12-23&ll=23.7550,90.4050&z=12` (Busy Day: 50 District-wide + Mirpur 10 + Mohammadpur 8 + Exact pins) and `z=15.5` over Old Dhaka DC Office & Dhanmondi/Bailey Rd:
- Verify 0 console/MapLibre errors.
- Verify Dhaka DC Office crest + 7 orbiting beat diamonds render cleanly over `[90.4111, 23.7104]`.
- Verify `N = 2..6` co-located pins separate with Soft Halo and `N > 6` hubs (Mirpur 10, Mohammadpur 8) render as Mini Beat Orbits.
- Verify clicking an orbiting beat diamond opens the Dhaka drawer pre-filtered to that beat without zooming out.
- Verify Light ↔ Dark theme toggle preserves all orbits, badges, and counts.
