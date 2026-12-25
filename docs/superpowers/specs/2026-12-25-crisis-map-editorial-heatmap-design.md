# Developing Crisis Map Visualization — Editorial Glass + Heatmap Design

- **Date:** 2026-12-25
- **Branch:** `feat/crisis-map-visualization`
- **Status:** Approved via interactive mockups (`v1`–`v5`) — implementing

## Intent & Problem Diagnosis
When a developing crisis accumulates hundreds of updates (e.g., 804 updates across multiple days), the previous Event Story Mode rendering broke down in four ways:
1. **Unclustered overlap:** Every non-`National` step plotted as an individual 25px circle, stacking `District-wide` and `Upazila` updates directly on shared centroids.
2. **Forced overlapping text:** `developing-event-pins-number` used `text-allow-overlap: true` and `text-ignore-placement: true`, collapsing numbers into unreadable ink.
3. **Spiderweb trajectory:** `developing-event-trajectory-line` connected every consecutive step across Bangladesh.
4. **Flat district fill:** `districts-event-affected-fill` tinted 1-update districts identically to 250-update epicenters.

## Approaches Considered
- **Approach A — Crisis Pulse Map:** Graduated district choropleth + zero-overlap clusters + continuous zoom-adaptive spread flow + day replay. Evolved across mockups `v3`–`v5` into **3-tier Editorial Glass Capsules** with 2D anti-collision repulsion, leader ticks, and sub-locality labels.
- **Approach B — Cluster-First Orbital Bloom:** Familiar News-lens radial bloom on click. Rejected in favor of Editorial + Heatmap for clearer country-level intensity and lower click friction on 804-update crises.
- **Approach C — Newsroom Heatmap + Milestones:** Native density heatmap with 6 dynamic editorial milestones (`Epicenter`, `Latest`, `Peak Corroboration`, `Day 1 Origin`, `Fastest Surge`, `Secondary Hub`), dissolving into Editorial capsules past zoom `9.0`.

**Chosen direction:** Ship **both Editorial Glass (`editorial`, default) and Heatmap (`heatmap`)** as a user-selectable `Crisis Map View` segmented control inside `LayersMenu` when a developing event is active.

## Architecture & Key Decisions
1. **Adaptive threshold (`CRISIS_CLUSTER_THRESHOLD = 15`):** Small events (`≤ 15` localized steps in `editorial` view) preserve the classic numbered story trail and dashed trajectory for backward compatibility with existing tests and clean small-story clarity. Larger events (`> 15` localized steps) or `heatmap` view activate Crisis Mode.
2. **Pure zero-overlap geometry engine (`src/components/map/crisisLayout.ts`):**
   - `computeZeroOverlapClusters`: spatial-grid bucketing + iterative greedy merge enforcing `dist >= outerR_i + outerR_j + 14px` at every zoom level.
   - Sub-locality naming (`locality_name_*` / `upazila_name_*` / `<District> Central`) when `zoom >= 8.2` or when multiple clusters share a district slug so neighboring capsules never repeat `"Dhaka"`.
   - `layoutEditorialCapsules`: viewport-culls off-screen points, assigns 3 tiers (Tier 1: `count >= 40` or top 3; Tier 2: `8–39`; Tier 3: quiet badges `2–7` & luminous droplet pips `1`), runs 60-iter 2D box-repulsion, caps visible capsules at `14`, and demotes any remaining collider back to a compact badge.
   - `computeCrisisCorridors`: top `≤ 8` chronological spread corridors across distinct affected districts.
   - `computeCrisisMilestones`: up to 6 dynamic editorial milestones recomputed per day filter.
3. **MapLibre WebGL layers (`developingEvent.ts`, `types.ts`, `installMapLayers.ts`):**
   - Added `developing-event-heatmap` WebGL heatmap layer with Light/Dark and Crisis/Trending ramps plus optional zoom cross-dissolve (`8.4 → 9.4`).
   - Added 5-step graduated district choropleth fill color & opacity expressions for affected districts when district heat is enabled.
   - Existing `buildDevelopingEventGeoJson` remains untouched and excludes `National` steps (`coordinates: null`).
4. **Interactive overlay (`CrisisMapOverlay.tsx` + `crisisOverlay.css`):**
   - DPR-scaled `<canvas>` renders continuous zoom-adaptive Plasma Comet flow + arrival shockwaves (attenuated above zoom `8.5`, paused when `prefers-reduced-motion: reduce`, hover-isolated via `hoveredEventDistrictSlug`).
   - `<svg>` renders delicate `1px` leader ticks + centroid anchor dots for nudged capsules and milestone connectors.
   - Floating top-center Story Breadcrumb / Quick-Jump Focus Bar (`Epicenter`, `Latest #N`, `Peak Surge` at overview; `← All Bangladesh › <Filter>` when zoomed).
   - Rich viewport-clamped hover telemetry card (share `%`, daily sparkline, top 2 categories, latest headline).
   - Scoped keyboard shortcuts (`M` toggles Editorial ↔ Heatmap, `Space` toggles Play/Pause replay outside inputs/buttons).
5. **HUD & Drawer Integration:**
   - `LayersMenu.tsx`: clean `Editorial | Heatmap` `SegmentedControl` + 2 plain switches per view (EN / বাংলা).
   - `DevelopingEventDrawer.tsx`: removable location filter pill, inline category filter chips when `> 5` steps match, and bidirectional row hover highlighting on the map.
   - `DevelopingEventStepper.tsx`: `▶ Play / ⏸ Pause` day replay button (`1800ms` per day, respects reduced motion) and subtle daily activity sparkbars for large crises.

## Verification Plan
- Unit tests (`tests/unit/crisisLayout.test.ts`): verify threshold, 0 circle overlaps across zooms `[6.2, 7.5, 8.8, 10.0, 11.5]`, 0 capsule overlaps, `≤ 8` corridors, milestone selection, and 5-step choropleth expressions.
- `tsc --noEmit`, `eslint` on touched files, and `NEXT_PUBLIC_E2E=1 next build`.
