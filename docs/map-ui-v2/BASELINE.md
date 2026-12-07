# Map UI v2 — Codebase Baseline (Chunk 0)

Captured on `2026-12-07` from commit `bc6c15d` (`main`).

---

## 1. Stack & Architecture

- **Framework & Router:** Next.js `16.4.6` (App Router, Turbopack, `cacheComponents: true`, `partialPrefetching: true` in `next.config.ts`). React `19.3.0`, TypeScript `^5` (`strict: true`).
  - `/` (`src/app/page.tsx`): Client component dynamically importing `@/components/MapShell` with `ssr: false`.
  - `/home` (`src/app/home/page.tsx`): Editorial landing page using `homeTheme` (default `'light'`).
- **Styling:** Tailwind CSS `4.3.3` via `@tailwindcss/turbopack` (`next.config.ts:7-14`) and CSS-first configuration (`@import "tailwindcss";`, `@custom-variant dark`, `@theme inline`) in `src/app/globals.css`. No `tailwind.config.*` file exists.
- **State Management:** Zustand `5.1.0` (`src/store/useMapStore.ts`). No persistence middleware yet (`theme` defaults to `'dark'`, `homeTheme` defaults to `'light'`, `language` defaults to `'en'`).
- **Map Library:** `maplibre-gl` `^6.19.0` with explicit worker URL `/maplibre/maplibre-gl-worker.mjs` copied from `node_modules` via `scripts/copy-maplibre-worker.mjs` (`predev`, `prebuild`, `postinstall`).
  - Dark basemap (`src/components/map/BangladeshMap.tsx:42`): `https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json`
  - Light basemap (`src/components/map/BangladeshMap.tsx:43`): `https://basemaps.cartocdn.com/gl/positron-gl-style/style.json`
  - `attributionControl: false` on `MapLibreMap` (`src/components/map/BangladeshMap.tsx:753`).
- **i18n Mechanism:** No centralized dictionary yet. Components switch inline with `language === 'bn' ? ... : ...` against `useMapStore((s) => s.language)`. Food categories/cuisines/sorts use typed metadata maps (`SUGGESTED_CATEGORY_STYLE`, `FOOD_CUISINE_META` from `@/features/food`; `FOOD_SORT_META` in `src/lib/foodFormat.ts`). `<html lang="en">` in `src/app/layout.tsx:70` is currently static.
- **Fonts (`src/app/layout.tsx`):**
  - Google Fonts (`next/font/google`): `Bricolage_Grotesque` (`--font-display`), `Anek_Bangla` (`--font-bn-sans`), `Instrument_Serif` (`--font-serif-latin`), `JetBrains_Mono` (`--font-mono-raw`), `Tiro_Bangla` (`--font-bn-serif`).
  - Local font (`next/font/local`): `Megazoid-Regular-Testing.woff2` (`--font-megazoid`, wordmark).
- **Package Manager:** `bun@1.4.4` (`packageManager` in `package.json`).
- **Test Tooling:**
  - Unit tests: `bun test tests/unit` (`node:test` + `node:assert/strict` for root tests; note `bun test tests/unit` also executes `src/features/food/api/tests/unit/*.test.ts`).
  - E2E smoke tests: `@playwright/test@1.65.2` (Chromium only, `playwright.config.ts`, `e2e/map-smoke.spec.ts`), added in Chunk 0.

---

## 2. Verification Commands & Baseline Results

| Script | Command | Baseline Result (before Chunk 0 config) | Result after Chunk 0 |
| --- | --- | --- | --- |
| `dev` | `bun run dev` (`next dev`) | Working | Working |
| `typecheck` | `bun run typecheck` (`tsc --noEmit`) | Failed before `bun install` (`thamen-bhai` missing from `node_modules`) | **PASS** (0 errors) |
| `lint` | `bun run lint` (`eslint`) | **FAIL** — 1 error (`DistrictDrawer.tsx:42` `react-hooks/set-state-in-effect`), 1,196 warnings (1,191 from generated `public/maplibre/maplibre-gl-worker*.mjs`) | **PASS** — 0 errors, 6 warnings (`public/maplibre/**` ignored; `DistrictDrawer.tsx` rule temporarily downgraded to `warn`) |
| `test:unit` | `bun run test:unit` (`bun test tests/unit`) | No root unit test runner existed | **PASS** — 188 pass, 0 fail (4 files, ~0.73s) |
| `build` | `bun run build` (`next build`) | Failed before `bun install` (`thamen-bhai`); requires network for `next/font/google` | **PASS** — compiled 3.6s, TS 8.6s, 5/5 static pages (`/`, `/_not-found`, `/home`) |
| `test:e2e` | `bun run test:e2e` (`playwright test`) | Did not exist | **PASS** — 4 passed, 1 skipped (`test.fixme` for Chunk 1), ~11.3s (requires network for Carto basemap) |
| `verify` | `bun run verify` (`typecheck && lint && test:unit && build && test:e2e`) | Did not exist | **PASS** (~49s total) |

**Remaining 6 ESLint warnings (all pre-existing):**
1. `src/components/drawer/DistrictDrawer.tsx:42` (`react-hooks/set-state-in-effect`, downgraded to `warn` until Chunk 11/16)
2. `src/components/drawer/PriorityTab.tsx:3` (unused `ExternalLink`)
3. `src/components/map/BangladeshMap.tsx:1171` (`react-hooks/exhaustive-deps` on initial map mount effect)
4. `src/features/food/api/server.ts:12` (`import/no-anonymous-default-export`)
5. `src/features/food/api/tests/client/food_service.test.ts:281` (unused `_request`)
6. `src/features/food/api/tests/types/rpc.test-d.ts:9` (unused `client`)

---

## 3. Audit Findings Check (against actual `file:line`)

Note: `docs/map-ui-v2/ORIGINAL_PROPOSAL.md` is not present in the repository; the findings below are verified against the audit points referenced in Part 1 of the Map UI v2 design review and `SPEC.md`.

| # | Audit Finding | Status | Code Evidence (`file:line`) |
| --- | --- | --- | --- |
| 1 | Districts become unclickable when Priority layer is OFF | **Confirmed** | `BangladeshMap.tsx:191-197` sets `districts-fill` visibility to `'none'` when `priority` is off; `BangladeshMap.tsx:1006-1010` (hover) and `1138-1143` (click) query `['priority-beacons-circle', 'news-density-circles', 'districts-fill']` with no always-visible hit layer. |
| 2 | District hover tooltip interpolates strings into `innerHTML` unescaped | **Confirmed** | `BangladeshMap.tsx:1041-1060` builds district tooltip via `tooltipRef.current.innerHTML = ...` without `escapeHtml` (food tooltip at `954-993` does use `escapeHtml`, district tooltip does not). Tooltips are also not clamped to viewport edges (`995-996`, `1061-1062`). |
| 3 | `.no-scrollbar` class is used but undefined in CSS | **Confirmed** | Used in `FoodFilterBar.tsx:64`; absent from `src/app/globals.css`. |
| 4 | Map defaults to dark theme (`theme: 'dark'`) unlike `/home` (`homeTheme: 'light'`) | **Confirmed** | `useMapStore.ts:99` (`theme: 'dark'`), `useMapStore.ts:100` (`homeTheme: 'light'`), `useMapStore.ts:98` (`activeLayers: new Set(['priority', 'news', 'civic'])`). |
| 5 | Alert colours (red/amber) collide with food category pins, video ring, and selection ring | **Confirmed** | `SUGGESTED_CATEGORY_STYLE` uses `#e54d2e`/`#ef4444`/`#f59e0b`/`#f97316`; `BangladeshMap.tsx:448-451` uses rose `#f43f5e` for video ring and `470` uses amber `#fbbf24` for selected food pin stroke. |
| 6 | MapLibre `attributionControl` is disabled (`attributionControl: false`); attribution only shows when Food is active | **Confirmed** | `BangladeshMap.tsx:753` (`attributionControl: false`); `MapLegend.tsx:112-123` renders OSM/Overture attribution only when `isFoodActive`. |
| 7 | Locked "Coming Soon" stubs rendered in `LeftLayerRail`; pulsing/rotating `PriorityTicker` always shown on `sm+` | **Confirmed** | `LeftLayerRail.tsx:30-31` (`flood`, `citizen` with `comingSoon: true`); `PriorityTicker.tsx:19,53-59,101` (`animate-ping`, 5.5s auto-rotate). |
| 8 | Right-side drawers (`420px`) shift `MapControls` and `FoodFilterBar` manually; multiple independent `Escape` listeners | **Confirmed** | `DistrictDrawer.tsx:110`, `FoodPinDrawer.tsx:387`, `MapControls.tsx:43`, `FoodFilterBar.tsx:58`; 4 separate `Escape` handlers (`MapShell.tsx:235`, `DistrictDrawer.tsx:60`, `FoodPinDrawer.tsx:239`, `TopSearchBar.tsx:98`). |

---

## 4. Codebase Inventory (`file:line`)

### 4.1 `activeLayers` reads & writes
- **Definition & writes (`src/store/useMapStore.ts`):**
  - `34`: `activeLayers: Set<MapLayerType>`
  - `98`: initial `new Set<MapLayerType>(['priority', 'news', 'civic'])`
  - `135-152`: `toggleLayer`
  - `153-159`: `enableLayer`
  - `196-205`: `applyCalibrationToMap` (unused externally)
  - `207-217`: `openFoodPin` (auto-adds `'food'`)
- **Reads:**
  - `src/components/hud/LeftLayerRail.tsx:35,55,71`
  - `src/components/map/BangladeshMap.tsx:181,185-187,356,360,537-538,546,675,680,781,786,916,1086,1195-1198,1297,1521,1526,1540-1543`
  - `src/components/map/FoodFilterBar.tsx:30,51`
  - `src/components/map/FoodRankedList.tsx:25,39`
  - `src/components/map/MapLegend.tsx:13,16`
  - `src/components/MapShell.tsx:67,101,105,136-137`

### 4.2 `theme` & `homeTheme` reads & writes
- **Definition & writes (`src/store/useMapStore.ts`):** `35-36, 62-65, 99-100, 160-165`
- **Map `theme` reads:**
  - `src/components/MapShell.tsx:64,76,81-82,254` (syncs `document.documentElement` `.dark` & `data-theme`)
  - `src/components/map/BangladeshMap.tsx:522-524,542,1488-1606` (also syncs `document.documentElement` `.dark` & `data-theme` — duplicate of `MapShell`)
  - `src/components/map/MapControls.tsx:11-12,16,91` (only toggle button on `/`)
  - `src/components/map/MapLegend.tsx:11,15`
  - `src/components/map/FoodFilterBar.tsx:32,53`
  - `src/components/map/FoodRankedList.tsx:35,41`
  - `src/components/hud/LeftLayerRail.tsx:38-39`
  - `src/components/hud/TopSearchBar.tsx:17-18`
  - `src/components/hud/PriorityTicker.tsx:40-41`
  - `src/components/drawer/DistrictDrawer.tsx:32-33`
  - `src/components/drawer/PriorityTab.tsx:31-32`
  - `src/components/drawer/NewsAggregatorTab.tsx:38-39`
  - `src/components/drawer/CivicInfoTab.tsx:14-15`
  - `src/components/drawer/FoodPinDrawer.tsx:200,202`
- **`/home` `homeTheme` reads/writes:** `src/app/home/page.tsx:15,20-21`, `HomeNavbar.tsx:20-23,170`, `HeroSection.tsx:34-35`, `CivicPipelineAccordion.tsx:61-62`, `ContinuityCascadeCard.tsx:39-40`, `EmeraldSweepHeading.tsx:114-115`.

### 4.3 `window.__aparajeyo_map` reads & writes
- **Write/cleanup:** `src/components/map/BangladeshMap.tsx` — gated behind `process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_E2E === '1'` (updated in Chunk 2; `bun run verify` builds with `NEXT_PUBLIC_E2E=1` for Playwright).
- **Production reads:** **0** (Chunk 2 migrated `src/components/map/MapControls.tsx` to `useMapInstance()` from `src/components/map/MapContext.tsx`).
- **Test reads:** `e2e/map-smoke.spec.ts` (uses `window.__aparajeyo_map` to await style/layer readiness, assert custom layer IDs, and project Dhaka coordinates).

### 4.4 `isPriorityModalOpen` & `signalCalibration`
- `isPriorityModalOpen` / `setIsPriorityModalOpen`: defined in `src/store/useMapStore.ts:40,70,104,171` — **0 external usages**.
- `signalCalibration` / `applyCalibrationToMap`: defined in `src/store/useMapStore.ts:12,43,76,107,196-205` — **0 external usages** (`CivicCalibrationSection.tsx` uses local React state).

### 4.5 `keydown` / `Escape` listeners (map route `/`)
1. `src/components/MapShell.tsx:233-249` — global `window` `keydown`: on `Escape`, calls `closeDrawer()`, `closeFoodPin()`, `setSearchQuery('')`, and strips `?pin` from URL.
2. `src/components/drawer/DistrictDrawer.tsx:58-64` — global `window` `keydown`: on `Escape && isDrawerOpen`, calls `closeDrawer()`.
3. `src/components/drawer/FoodPinDrawer.tsx:237-243` — global `window` `keydown`: on `Escape && isOpen`, calls `handleClose()`.
4. `src/components/hud/TopSearchBar.tsx:97-101` — input `onKeyDown`: on `Escape`, calls `setIsFocused(false)`.

### 4.6 What the `civic` layer renders
- In `src/components/map/BangladeshMap.tsx:330-350` (and `1197, 1215-1222, 1558-1560`), `activeLayers.has('civic')` controls **only** the `civic-labels` symbol layer: district centroid name labels (`district_name` / `district_name_bn`) displayed at `minzoom: 7.4`. It does **not** control civic info in the drawer.

### 4.7 User-facing strings inventory (map HUD, map, drawers)
All strings are currently inline literals (EN/BN ternaries) unless noted:
- `src/components/hud/LeftLayerRail.tsx`: layer labels (`Priority Issues`/`জরুরি সমস্যা`, `News Density`/`সংবাদ ঘনত্ব`, `Civic Info`/`নাগরিক তথ্য`, `Food & Spots`/`খাবার ও স্পট`, `Flood / Weather`/`বন্যা ও আবহাওয়া`, `Citizen Reports`/`নাগরিক রিপোর্ট`), badges (`Coming Soon`/`শীঘ্রই আসছে`, `Active`/`সক্রিয়`, `Off`/`বন্ধ`).
- `src/components/hud/TopSearchBar.tsx`: home title (`Aparajeyo Bangla — Home`), placeholder (`Search districts or news…`/`জেলা বা সংবাদ খুঁজুন…`), clear aria-label (`Clear search`), group headings (`Districts`/`জেলাসমূহ`, `News`/`সংবাদ`), language button (`বাংলা`/`EN`, title `Switch Language / ভাষা পরিবর্তন`).
- `src/components/hud/PriorityTicker.tsx`: `{n} Alerts`/`{n} সতর্কতা`, `National Broadcasts`/`জরুরি জাতীয় সম্প্রচার`, `{n} active`/`{n} টি সক্রিয়`, relative time (`{n}m ago`/`{n} মি. আগে`, etc.), raw English severity values (`Critical`, `High`, `Advisory`).
- `src/components/map/MapControls.tsx`: aria-labels (`Zoom in`, `Zoom out`, `Reset country view`, `Switch to Light Mode`, `Switch to Dark Mode`) — EN only.
- `src/components/map/MapLegend.tsx`: `Severity Legend`/`সতর্কতার মাত্রা`, severity labels (`Critical`/`জরুরি / সংকটাপন্ন`, `High`/`উচ্চ সতর্কতা`, `Advisory`/`পরামর্শমূলক`, `Normal`/`স্বাভাবিক`), `Food & Spots`/`খাবার ও স্পট`, `Has review video`/`রিভিউ ভিডিওসহ`, category labels from `SUGGESTED_CATEGORY_STYLE`, fallback OSM/Overture attribution text.
- `src/components/map/FoodFilterBar.tsx`: `Food`/`খাবার`, `Has Video`/`ভিডিওসহ`, `List`/`তালিকা`, sort chips from `FOOD_SORT_META` (`src/lib/foodFormat.ts`), `All`/`সব ধরন`, category labels from `SUGGESTED_CATEGORY_STYLE`, raw `selectedDistrictPcode` (e.g. `BD3026`), `Clear district filter`/`জেলা ফিল্টার সরান`, truncated/stale/error/Retry messages.
- `src/components/map/FoodRankedList.tsx`: `Food places list`/`খাবারের স্থানের তালিকা`, sort titles from `FOOD_SORT_META`, `{n} places`/`{n}টি স্থান`, loading/empty/show more/truncated messages, `Video`/`ভিডিও`.
- `src/components/map/BangladeshMap.tsx`: cluster & pin hover tooltips (`food spots`/`টি খাবার স্পট`, `Click to expand cluster`/`বিস্তারিত দেখতে ক্লিক করুন`, `Video`/`ভিডিও আছে`, `views`/`ভিউ`, `alert(s)`/`জরুরি সতর্কতা`, `news`/`সংবাদ`), toast/error strings (`Invalid district filter cleared`, `Category filter reset`, `Food spots temporarily unavailable`, and BN equivalents).
- `src/components/drawer/DistrictDrawer.tsx`: tabs (`Alerts`/`জরুরি সতর্কতা`, `News Feed`/`সংবাদ ফিড`, `Civic Info`/`নাগরিক তথ্য`), `Loading…`/`লোড হচ্ছে…`, `Loading district intelligence…`/`তথ্য লোড হচ্ছে…`, `{division} Division · Bangladesh`, `Close drawer`.
- `src/components/drawer/PriorityTab.tsx`: empty state (`No Active Priority Alerts` / `কোনো জরুরি সতর্কতা নেই`, description), relative time, raw English `issue.severity` & `issue.category`.
- `src/components/drawer/NewsAggregatorTab.tsx`: 7 news category labels, `Filter Outlet:`/`গণমাধ্যম ফিল্টার:`, `All Outlets`/`সকল গণমাধ্যম (All Outlets)`, empty state, `Covered by {n} outlets`, `Read Outlets`/`মূল উৎস সরাসরি পড়ুন`.
- `src/components/drawer/CivicInfoTab.tsx`: `District Overview`/`সংক্ষিপ্ত জেলা বিবরণ`, `Emergency Hotlines`/`জরুরি যোগাযোগ নম্বর`, `Civic Notices`/`প্রশাসনিক নোটিশ`, `Administrative Intelligence`/`প্রশাসনিক তথ্য`.
- `src/components/drawer/FoodPinDrawer.tsx` & `FoodReviewsSection.tsx`: place details header/loading/404/retry states, `Copy share link`/`লিংক কপি করুন`, `Copied`/`কপি হয়েছে`, `views`/`ভিউ`, `Featured Videos`/`সম্পর্কিত ভিডিও`, `Starts`/`শুরু`, `Source:`/`উৎস:`, photo fallback (`Photo unavailable`/`ছবিটি প্রদর্শন করা যাচ্ছে না`), full guest review form/list/moderation strings in `FoodReviewsSection.tsx`.

---

## 5. Data Inventory

| Source | Status | Origin | Notes |
| --- | --- | --- | --- |
| **District boundaries & names** | **Static (live geo)** | `public/data/bangladesh-districts.geojson` (64 features) + `src/lib/districtPcodes.ts` (64 slug ↔ ADM2_PCODE pairs) | Each GeoJSON feature has `district_code` (slug), `district_name`, `district_name_bn`, `division`, `division_bn`, `bbs_code` (ADM2_PCODE), `lat`, `lon`. |
| **Priority alerts** | **Mock** | `src/data/mockData.ts:616` via `src/services/dataService.ts` | 8 active hardcoded `priorityIssues` (with simulated 80ms delay). **Must not escalate in v2 while `sample`.** |
| **News clusters** | **Mock** | `src/data/mockData.ts:694` via `src/services/dataService.ts` | Hardcoded `newsClusters` across sample districts. |
| **Civic info** | **Mock / template** | `src/data/mockData.ts:849,874` via `src/services/dataService.ts` | Hardcoded for select districts; `getCivicInfo()` generates generic fallback hotlines (`999`, `16263`, etc.) and overview for all others. |
| **Food spots, details, reviews, views** | **Live API** | `@/features/food` (`createFoodService`) → `NEXT_PUBLIC_FOOD_API_BASE_URL` (local `http://127.0.0.1:8002` or prod `https://aparajeyo-bangla-food.onrender.com`) | Real PostgreSQL/PostGIS dataset (`dataset_version: 2026-11-27`, ~16,487 active places total). |

### Live Food Spot Counts per Category (Production API, `dataset_version: 2026-11-27`)

| Category | National Featured (`total_count: 860`, `truncated: false`) | % of National | Dhaka `BD3026` (`total_count: 5000`, `truncated: true`) | % of Dhaka (top 5,000) |
| --- | ---: | ---: | ---: | ---: |
| `restaurant` | 639 | 74.3% | 2,792 | 55.8% |
| `fast_food` | 100 | 11.6% | 963 | 19.3% |
| `cafe` | 74 | 8.6% | 654 | 13.1% |
| `sweets_bakery` | 22 | 2.6% | 359 | 7.2% |
| `dessert` | 13 | 1.5% | 55 | 1.1% |
| `tea_stall` | 10 | 1.2% | 142 | 2.8% |
| `food_court` | 2 | 0.2% | 35 | 0.7% |
| `street_food` | 0 | 0.0% | 0 | 0.0% |
| `other` | 0 | 0.0% | 0 | 0.0% |

**Implication for Chunk 10 (`SPEC.md §2.6` food groups):**
- `restaurants` (`restaurant` + `food_court`): 74.5% national / 56.5% Dhaka
- `cafe_fast` (`cafe` + `fast_food`): 20.2% national / 32.3% Dhaka
- `sweets` (`sweets_bakery` + `dessert`): 4.1% national / 8.3% Dhaka
- `street_tea` (`street_food` + `tea_stall`): **1.2% national / 2.8% Dhaka** (below the 3% threshold in Chunk 10! Flagged for review before Chunk 10).
