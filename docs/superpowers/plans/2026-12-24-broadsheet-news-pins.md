# Broadsheet Ink News Pins & Overlay UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace legacy rainbow News pins, density blobs, target rings, and neon category badges with the Broadsheet Ink & Warm Paper pin and editorial UI system across both the News overlay and the Travel overlay (`travelShowNewsAlerts`).

**Architecture:** Centralize the 9 approved filled 24×24 SVG silhouettes and Broadsheet Ink palette in `src/components/map/newsIcons.ts` paired with a thin `<NewsCategoryIcon />` React wrapper in `src/components/news/NewsCategoryIcon.tsx`. Bake MapLibre Canvas 2D composite squircle, diamond, and terracotta alert-pip pin images for `news-pins` symbol layers (shared automatically by News and Travel overlays), then migrate every News drawer, banner, time bar, tooltip, and Map Key section (News + Travel) to monochrome broadsheet typography.

**Tech Stack:** Next.js 16, React 19, TypeScript 5, Tailwind CSS 4, MapLibre GL 6, Canvas 2D API, Bun (`bun test tests/unit`), ESLint 9, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-broadsheet-news-pins-design.md`

---

## Global Constraints

- **WCAG 2.2 AA contrast:** All map pin colors and `--lens-news` must meet ≥ 3:1 contrast against both Carto Positron land (`#f2f2f2`) and Dark Matter land (`#262626`); UI text must meet ≥ 4.5:1 (`tests/unit/tokens.test.ts`).
- **Bangla typography:** Zero `uppercase` or `tracking-*` on Bangla (`bn`) text — always gate uppercase styling with `latinCaps(language)`.
- **Bilingual EN/BN parity:** All labels, counts (`formatNumber`), and alerts work in English and Bangla without attaching Bangla case suffixes to dynamic names.
- **Node-safe layer builders:** `buildNewsLayers` stays pure with zero DOM access. Canvas 2D baking is guarded by `typeof document !== 'undefined'`.
- **Safe tooltip rendering:** `renderNewsPinTooltip` and `renderNewsClusterTooltip` strictly use `textContent` and safe DOM creation (never `innerHTML`) and remain compatible with `FakeDocument` (`createElement`-only mock) in `tests/unit/tooltip.test.ts`.
- **Map UI v2 layout invariants:** Zero HUD zone collisions, no `backdrop-filter` on panels/drawers, 44×44px minimum touch targets on mobile, no pulsing or looping animations.
- **Event Story Mode dimming:** When `developingEventActive` is true, `installMapLayers.ts` dims background news pins, clusters, alert pips, and labels by `eventDimFactor = 0.2` using layer-appropriate paint properties (`icon-opacity` on symbol layers, never `circle-opacity`).
- **Verification baseline:** `bun run typecheck && bun run lint && bun run test:unit`.

## Review Focus

1. **Theme switch mid-session (Light ↔ Dark):** `syncMapLayerState` must re-register news pin icons for the new theme and update `icon-image` on `news-pins-exact`, `news-pins-upazila`, `news-pins-district`, `news-pins-alert-pip`, plus `news-clusters` `circle-color`/`circle-stroke-color` and `news-cluster-count` `text-color`, so pins never stay stuck in the old theme's ink. *(Pinned in Task 2)*
2. **Unknown/future `category` slug from News API:** MapLibre `match` expressions in `buildNewsLayers` / `syncMapLayerState` and `<NewsCategoryIcon />` must fall back cleanly to `'other'` (`Newspaper`) instead of throwing or hiding the pin. *(Pinned in Task 1 & Task 2)*
3. **Travel overlay co-rendering (`lens === 'travel'`):** When `travelShowNewsAlerts` is true, `news-pins-*` and `news-pins-alert-pip` show ONLY `is_travel_alert === true` pins; when false, all news layers hide cleanly. *(Pinned in Task 2)*
4. **Multiple `HeartPulse` icons mounted simultaneously in React:** `<NewsCategoryIcon />` must use React `useId()` for its SVG `<mask id>` so unmounting one drawer/popover never blanks another `HeartPulse` icon on screen. *(Pinned in Task 1)*
5. **Event Story Mode dimming & Node-only test execution:** `syncMapLayerState` must set `icon-opacity` (not `circle-opacity`) on symbol pin layers when `developingEventActive` is true, and `registerNewsMapIcons` / `buildNewsLayers` must be no-op/pure when `document` is undefined. *(Pinned in Task 1 & Task 2)*

## File Structure

- **Create**
  - `src/components/map/newsIcons.ts` — Canonical 24×24 filled silhouettes (from approved specimen), `NEWS_PIN_PALETTE`, image-ID helpers, Canvas 2D pin baking, and `registerNewsMapIcons(map, theme)`.
  - `src/components/news/NewsCategoryIcon.tsx` — Thin React wrapper rendering the exact same 24×24 silhouettes (`useId()` mask for `HeartPulse`) plus `legacyCategoryToNewsCategory`.
  - `tests/unit/newsIcons.test.ts` — Unit tests for tokens/category style, icon coverage, fallback, `useId()` mask uniqueness, Node safety, and bilingual `news.key.*` copy.
- **Modify**
  - `src/styles/mapTokens.ts` — Set `lensNews` to `#172026` (light) and `#f4f1ea` (dark).
  - `src/app/globals.css` — Mirror `--lens-news` to `#172026` (light) and `#f4f1ea` (dark).
  - `src/features/news/constants.ts` — Add `NewsCategoryIconId`, neutralize `NEWS_CATEGORY_STYLE` colors + attach `icon`, switch `getCorroborationMeta` 50–69 band to slate, neutralize `OUTLET_SCOPE_META` pills.
  - `src/components/map/layers/news.ts` — Remove `news-density-circles` and `news-pins-upazila-ring`; replace circle pin layers with symbol pin layers + `news-pins-selected-halo` + `news-pins-alert-pip` + Broadsheet Ink clusters.
  - `src/components/map/installMapLayers.ts` — Remove `news-density-circles` references; call `registerNewsMapIcons(map, ctx.theme)`; sync theme-dependent `icon-image`/cluster paint and `icon-opacity` Event Story Mode dimming.
  - `src/components/map/hooks/useDistrictInteractions.ts` — Update hover/click hit-test layer lists; drop `news-pins-upazila-ring` and `news-density-circles`; stop passing neon `categoryColor` to tooltips.
  - `src/lib/mapTooltip.ts` — Remove neon category dot from `renderNewsPinTooltip`, switch corroboration 50–69 to slate, neutralize `sky-300` in `renderNewsClusterTooltip` and `renderDistrictTooltip`.
  - `src/components/drawer/NewsAggregatorTab.tsx` — Replace colored dots/pills with `<NewsCategoryIcon />` and broadsheet wire-desk hairline rows; neutralize legacy `sky` chrome while keeping `outlet.logoColor` dots.
  - `src/components/drawer/NewsPinDrawer.tsx` — Monochrome header kicker, burnt-terracotta travel-alert dot, neutralized `sky` chrome and Broadsheet Ink "Full Coverage" CTA.
  - `src/components/drawer/DevelopingEventDrawer.tsx` — Replace category dots with `<NewsCategoryIcon />`, neutralize `sky` links and `indigo` National badge (keep tier colors `#b91c1c`/`#1d4ed8` and amber selected border for Part 2).
  - `src/i18n/map.ts` — Add `news.key.exact`, `news.key.upazila`, `news.key.district`, `news.key.cluster`, `news.key.travelAlert` (EN & BN).
  - `src/components/hud/NationalNewsBanner.tsx` — Monochrome `<NewsCategoryIcon />` rows and neutralized globe/header accents.
  - `src/components/map/NewsTimeBar.tsx` — Replace colored category dots in `Topics` strip with `<NewsCategoryIcon />`.
  - `src/components/hud/MapKeyV2.tsx` — Broadsheet Ink pin anatomy + 9-icon grid in News section; update Travel section `travelShowNewsAlerts` icon to squircle + terracotta pip.
  - `tests/unit/newsTimeWindow.test.ts` — Assert omitted legacy layers, symbol pin layers, Travel co-rendering filter, unknown-category fallback, theme-reactive paint/images, and `icon-opacity` Event Story Mode dimming.
  - `tests/unit/tooltip.test.ts` — Assert zero neon dot on news tooltips, slate corroboration for 50–69, emerald for ≥70, and zero `text-sky-300` on news cluster and district tooltips.

---

### Task 1: Broadsheet Ink Tokens, Category Metadata & Canonical 9-Icon System

**Files:**
- Modify: `src/styles/mapTokens.ts:35,55`
- Modify: `src/app/globals.css:44,100`
- Modify: `src/features/news/constants.ts:30-156`
- Create: `src/components/map/newsIcons.ts`
- Create: `src/components/news/NewsCategoryIcon.tsx`
- Create: `tests/unit/newsIcons.test.ts`
- Test: `tests/unit/tokens.test.ts`

**Interfaces:**
- Consumes: `NEWS_CATEGORIES`, `NewsCategory` from `@/features/news`, `Theme` from `@/types`, `NewsCategory` (legacy) from `@/types`.
- Produces:
  - `type NewsCategoryIconId = 'Vote' | 'Siren' | 'BusFront' | 'CloudLightning' | 'Banknote' | 'Building2' | 'HeartPulse' | 'GraduationCap' | 'Newspaper'` (exported from `src/features/news/constants.ts`).
  - `NEWS_CATEGORY_STYLE: Record<NewsCategory, { label_en: string; label_bn: string; color: string; icon: NewsCategoryIconId }>` (all `color` values = `'#172026'`).
  - `NEWS_PIN_PALETTE: Record<Theme, { ink: string; paper: string; rim: string; alertPip: string; glyphOnInk: string; glyphOnPaper: string }>`.
  - `NEWS_CATEGORY_SILHOUETTES: Record<NewsCategory, { viewBox: '0 0 24 24'; paths: readonly { d: string; fillRule?: 'evenodd' | 'nonzero' }[]; cutoutStroke?: { d: string; strokeWidth: number; lineCap: 'round'; lineJoin: 'round' } }>`.
  - `getNewsPinImageId(precision: 'Exact' | 'Upazila', category: NewsCategory, theme: Theme): string`
  - `getNewsDistrictPinImageId(theme: Theme): string`
  - `getNewsAlertPipImageId(theme: Theme): string`
  - `registerNewsMapIcons(map: MapLibreMap, theme: Theme): void`
  - `NewsCategoryIcon(props: { category: NewsCategory | string; size?: number; className?: string }): React.ReactElement`
  - `legacyCategoryToNewsCategory(category: LegacyNewsCategory): NewsCategory`

- [ ] **Step 1: Write the failing unit tests in `tests/unit/newsIcons.test.ts`**

  Assert:
  - Every entry in `NEWS_CATEGORIES` has a matching key in `NEWS_CATEGORY_STYLE` with `color === '#172026'` and a non-empty `icon` matching `NEWS_CATEGORY_SILHOUETTES[cat]`.
  - Zero neon hex colors (`#ec4899`, `#ef4444`, `#38bdf8`, `#f59e0b`, `#10b981`, `#8b5cf6`, `#14b8a6`, `#6366f1`) appear in any `NEWS_CATEGORY_STYLE[cat].color`.
  - `getCorroborationMeta(60).textClass` includes `slate` and does NOT include `sky`; `getCorroborationMeta(75).textClass` includes `emerald`.
  - Every `OUTLET_SCOPE_META` `badgeClass` excludes `indigo`, `sky`, and `amber`.
  - `getNewsPinImageId('Exact', 'politics', 'light') === 'news-pin-exact-politics-light'`, `getNewsPinImageId('Upazila', 'crime', 'dark') === 'news-pin-upazila-crime-dark'`, `getNewsDistrictPinImageId('light') === 'news-pin-district-light'`, `getNewsAlertPipImageId('dark') === 'news-alert-pip-dark'`.
  - `registerNewsMapIcons` is a safe no-op when `document` is undefined (passes a minimal `{ hasImage: () => false, addImage: () => { throw new Error('should not call'); } }` stub).
  - Rendering two `<NewsCategoryIcon category="health" />` elements via `react-dom/server` `renderToStaticMarkup` produces distinct `<mask id="...">` values.
  - Rendering `<NewsCategoryIcon category="future_unknown_cat" />` produces the same SVG path data as `<NewsCategoryIcon category="other" />`.
  - `legacyCategoryToNewsCategory` maps `Disaster` → `weather_disaster`, `Infrastructure` → `civic`, `Politics` → `politics`, `Economy` → `economy`, `Crime` → `crime`, `Local` → `other`, `All` → `other`.

- [ ] **Step 2: Run the failing test**

  Run: `cd aparajeyo-bangla && bun test tests/unit/newsIcons.test.ts`
  Expected: FAIL (missing `newsIcons.ts` / `NewsCategoryIcon.tsx` / `icon` field).

- [ ] **Step 3: Update tokens and constants**

  - In `src/styles/mapTokens.ts`: change `light.lensNews` to `'#172026'` and `dark.lensNews` to `'#f4f1ea'`.
  - In `src/app/globals.css`: change light `--lens-news` to `#172026` and dark `--lens-news` to `#f4f1ea`.
  - In `src/features/news/constants.ts`:
    - Export `NewsCategoryIconId`.
    - Update `NEWS_CATEGORY_STYLE`: set `color: '#172026'` for all 9 entries and add `icon`:
      `transport: 'BusFront'`, `weather_disaster: 'CloudLightning'`, `civic: 'Building2'`, `crime: 'Siren'`, `economy: 'Banknote'`, `politics: 'Vote'`, `health: 'HeartPulse'`, `education: 'GraduationCap'`, `other: 'Newspaper'`.
    - In `OUTLET_SCOPE_META`, set every `badgeClass` to `'border border-slate-300/80 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200'`.
    - In `getCorroborationMeta`, change the `score >= 50` branch to `iconClass: 'text-slate-600 dark:text-slate-300'`, `textClass: 'text-slate-700 dark:text-slate-300'` (keep `>= 85`, `>= 70`, and `< 50`).

- [ ] **Step 4: Implement `src/components/map/newsIcons.ts`**

  - Copy the exact 24×24 filled silhouettes from `/home/bad/.gemini/antigravity/brain/9ce0ca21-41f3-40b4-bcfd-500184adfa3a/news_icon_specimen.html` (convert `<rect>` shapes to equivalent `<path d="...">` strings so every silhouette uses the uniform `paths` array for both Canvas `Path2D` and SVG).
  - For `health` (`HeartPulse`), store the heart silhouette in `paths` and the ECG stroke (`M3 12.2h4.2l1.6-3.2 2.2 6.4 2.1-4.8 1.3 1.6H21`, `strokeWidth: 2`, `lineCap: 'round'`, `lineJoin: 'round'`) in `cutoutStroke`.
  - Export `NEWS_PIN_PALETTE`:
    - `light`: `{ ink: '#172026', paper: '#faf8f4', rim: '#ffffff', alertPip: '#b43222', glyphOnInk: '#ffffff', glyphOnPaper: '#172026' }`
    - `dark`: `{ ink: '#f4f1ea', paper: '#14191f', rim: '#0b0f14', alertPip: '#f87171', glyphOnInk: '#172026', glyphOnPaper: '#f4f1ea' }`
  - Bake pins at `pixelRatio: 2`:
    - Exact & Upazila squircles: `56×56` canvas (`28×28` CSS px), inner squircle `42×42` centered with corner radius `11.5`, subtle drop shadow (`rgba(15,23,42,0.24)` light / `rgba(0,0,0,0.55)` dark, blur `4`, offsetY `2`), `1.8×2` rim stroke (Exact) or `2×2` ink border stroke (Upazila), and centered `24×24` glyph scaled to `24×24` canvas px (`ctx.fill(new Path2D(p.d), p.fillRule ?? 'nonzero')`).
    - For `cutoutStroke` (`HeartPulse`), render glyph onto a temporary offscreen `24×24`-unit canvas, stroke `cutoutStroke.d` with `globalCompositeOperation = 'destination-out'`, then `drawImage` onto the pin canvas so cutouts remain transparent on every fill.
    - District-wide diamond: `40×40` canvas (`20×20` CSS px), rotated rounded square filled with `palette.paper` and stroked with `palette.ink` (`lineWidth: 4`).
    - Alert pip: `24×24` canvas (`12×12` CSS px), circle filled with `palette.alertPip` and stroked with `palette.rim` (`lineWidth: 3.5`).
  - Guard all Canvas helpers with `typeof document === 'undefined' || typeof Path2D === 'undefined'`.
  - `registerNewsMapIcons(map, theme)` registers all 9 Exact, all 9 Upazila, 1 District diamond, and 1 Alert pip idempotently (`if (map.hasImage(id)) continue`).

- [ ] **Step 5: Implement `src/components/news/NewsCategoryIcon.tsx`**

  - Export `NewsCategoryIcon`: resolves unknown categories to `'other'`; uses React `useId()` to generate a unique `<mask id={maskId}>` whenever `silhouette.cutoutStroke` is defined; renders `<svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" className={className}>`.
  - Export `legacyCategoryToNewsCategory`: maps `Disaster` → `weather_disaster`, `Infrastructure` → `civic`, `Politics` → `politics`, `Economy` → `economy`, `Crime` → `crime`, `Local` → `other`, `All` → `other`.

- [ ] **Step 6: Run tests and typecheck**

  Run: `cd aparajeyo-bangla && bun test tests/unit/newsIcons.test.ts tests/unit/tokens.test.ts && bun run typecheck`
  Expected: PASS with zero errors.

- [ ] **Step 7: Commit**

  ```bash
  git add src/styles/mapTokens.ts src/app/globals.css src/features/news/constants.ts src/components/map/newsIcons.ts src/components/news/NewsCategoryIcon.tsx tests/unit/newsIcons.test.ts
  git commit -m "feat(news): add Broadsheet Ink tokens, category style, and 9-icon system"
  ```

---

### Task 2: MapLibre News Pin Layers, Sync & Interactions (News Overlay + Travel Overlay)

**Files:**
- Modify: `src/components/map/layers/news.ts`
- Modify: `src/components/map/installMapLayers.ts:28-64,199-206,251-345,660-678`
- Modify: `src/components/map/hooks/useDistrictInteractions.ts:645-705,815-828,1025-1065,1110-1138`
- Modify: `tests/unit/newsTimeWindow.test.ts`

**Interfaces:**
- Consumes: `NEWS_PIN_PALETTE`, `getNewsPinImageId`, `getNewsDistrictPinImageId`, `getNewsAlertPipImageId`, `registerNewsMapIcons` from `../newsIcons`, `MAP_TOKENS` from `@/styles/mapTokens`.
- Produces:
  - Updated `NEWS_PIN_LAYER_IDS = ['news-clusters', 'news-cluster-count', 'news-pins-selected-halo', 'news-pins-district', 'news-pins-upazila', 'news-pins-exact', 'news-pins-alert-pip', 'news-pins-label'] as const`.
  - Pure `buildNewsLayers(ctx: MapLayerContext): LayerSpecification[]` (no `news-density-circles`, no `news-pins-upazila-ring`).
  - Helper `buildNewsPinIconImageExpression(precision: 'Exact' | 'Upazila', theme: Theme): unknown[]` (shared by `buildNewsLayers` and `syncMapLayerState` for mid-session theme switches, with `'other'` fallback).

- [ ] **Step 1: Expand `tests/unit/newsTimeWindow.test.ts` with failing tests**

  Add tests verifying:
  - `buildNewsLayers` omits `'news-density-circles'` and `'news-pins-upazila-ring'`.
  - `buildNewsLayers` includes all 8 layers in `NEWS_PIN_LAYER_IDS` with expected types (`news-clusters` circle, `news-cluster-count` symbol, `news-pins-selected-halo` circle, `news-pins-district` symbol, `news-pins-upazila` symbol, `news-pins-exact` symbol, `news-pins-alert-pip` symbol, `news-pins-label` symbol).
  - For `lens: 'travel'` and `travelShowNewsAlerts: true`, all 8 layers have `visibility: 'visible'` and `news-pins-alert-pip` filter checks `['==', ['get', 'is_travel_alert'], true]`; for `travelShowNewsAlerts: false`, all 8 layers have `visibility: 'none'`.
  - `buildNewsPinIconImageExpression('Exact', 'light')` falls back to `'news-pin-exact-other-light'`, and `'dark'` maps to `*-dark` IDs.
  - `news-clusters` uses `MAP_TOKENS.light.lensNews` (`#172026`) in light mode and `MAP_TOKENS.dark.lensNews` (`#f4f1ea`) in dark mode; `news-pins-selected-halo` uses `tokens.selectionRing` / `tokens.selectionHalo` (no `#fbbf24`).
  - `syncMapLayerState` with a lightweight recording mock map (`getLayer`, `getSource`, `setLayoutProperty`, `setFilter`, `setPaintProperty`, `hasImage`, `addImage`):
    - On `developingEventActive: true`, calls `setPaintProperty(id, 'icon-opacity', 0.19)` (i.e. `0.95 * 0.2`) on `news-pins-exact`, `news-pins-upazila`, `news-pins-district`, `news-pins-alert-pip` — and NEVER calls `setPaintProperty` with `'circle-opacity'` on those symbol layers.
    - On `theme: 'dark'`, updates `icon-image` on `news-pins-exact`, `news-pins-upazila`, `news-pins-district`, `news-pins-alert-pip` to dark image IDs and `news-clusters` `circle-color` to `#f4f1ea`.

- [ ] **Step 2: Run the failing test**

  Run: `cd aparajeyo-bangla && bun test tests/unit/newsTimeWindow.test.ts`
  Expected: FAIL (`news-density-circles` still present, `buildNewsPinIconImageExpression` missing, etc.).

- [ ] **Step 3: Refactor `src/components/map/layers/news.ts`**

  - Update `NEWS_PIN_LAYER_IDS` to the 8 layer IDs listed in Interfaces.
  - Add `alertPip` filter to `getNewsLayerFilters`: `['all', ...allUnclustered, ['==', ['get', 'is_travel_alert'], true]]`.
  - Export `buildNewsPinIconImageExpression(precision, theme)`: `['match', ['get', 'category'], ...pairs, getNewsPinImageId(precision, 'other', theme)]`.
  - Remove `news-density-circles` and `news-pins-upazila-ring` from `buildNewsLayers`.
  - `news-clusters`: stepped circle radius (`15 / 19 / 24` at `<10 / 10+ / 30+`), `circle-color: tokens.lensNews`, `circle-stroke-color: palette.rim`, `circle-stroke-width: 2`, `circle-opacity: 0.94`.
  - `news-cluster-count`: `Open Sans Bold`, `text-size: 11`, `text-color: palette.glyphOnInk`.
  - `news-pins-selected-halo`: circle behind pins visible when `feature-state.selected` (or subtle hover) using `tokens.selectionRing` / `tokens.selectionHalo`.
  - `news-pins-district`, `news-pins-upazila`, `news-pins-exact`: `symbol` layers with `icon-allow-overlap: true`, `icon-ignore-placement: true`, zoom-scaled `icon-size` (approx `0.78` at z6, `0.92` at z12, `1.0` at z16; `1.12×` hover, `1.25×` selected), and `icon-opacity: pinOpacity`.
  - `news-pins-alert-pip`: `symbol` layer filtered to `filters.alertPip`, `icon-image: getNewsAlertPipImageId(ctx.theme)`, `icon-offset: [11, -11]` (matching top-right squircle corner; tune visually if needed during verification), `icon-allow-overlap: true`, `icon-ignore-placement: true`, `icon-opacity: pinOpacity`.
  - `news-pins-label`: keep `minzoom: 11.5`, update `text-offset: [0, 1.55]`.

- [ ] **Step 4: Update `src/components/map/installMapLayers.ts`**

  - Remove `'news-density-circles'` from `CUSTOM_MAP_LAYER_IDS` and remove its `if (map.getLayer('news-density-circles'))` blocks in `syncMapLayerState`.
  - Import `registerNewsMapIcons` from `./newsIcons` and call `registerNewsMapIcons(map, ctx.theme)` in both `installMapLayers` and `syncMapLayerState`.
  - Update visibility/filter sync to iterate `NEWS_PIN_LAYER_IDS` (remove `news-pins-upazila-ring`, add `news-pins-selected-halo` and `news-pins-alert-pip` using `newsFilters.alertPip`).
  - Re-sync theme-reactive paint/layout on `news-clusters` (`circle-color`, `circle-stroke-color`, `circle-opacity`, `circle-stroke-opacity`), `news-cluster-count` (`text-color`, `text-opacity`), `news-pins-selected-halo` (`circle-stroke-color`, `circle-opacity` via `eventDimFactor`), `news-pins-exact` (`icon-image`, `icon-opacity`), `news-pins-upazila` (`icon-image`, `icon-opacity`), `news-pins-district` (`icon-image`, `icon-opacity`), `news-pins-alert-pip` (`icon-image`, `icon-opacity`), and `news-pins-label` (`text-color`, `text-halo-color`, `text-opacity`).

- [ ] **Step 5: Update `src/components/map/hooks/useDistrictInteractions.ts`**

  - Replace hover & click News hit-test layer arrays with `['news-pins-alert-pip', 'news-pins-exact', 'news-pins-upazila', 'news-pins-district', 'news-clusters']`.
  - Remove `'news-pins-upazila-ring'` and `'news-density-circles'` from hit-test arrays and the `else if (feat.layer.id === 'news-density-circles')` branch; pass `lensRef.current === 'news' ? 'news' : 'map'` to `selectDistrict` from the `districts-hit` branch so clicking a district polygon in the News lens continues opening the News section (per `SPEC.md §2.2`).

- [ ] **Step 6: Run tests, typecheck, and lint**

  Run: `cd aparajeyo-bangla && bun test tests/unit/newsTimeWindow.test.ts && bun run typecheck && bunx eslint --max-warnings=0 src/components/map/layers/news.ts src/components/map/installMapLayers.ts src/components/map/hooks/useDistrictInteractions.ts`
  Expected: PASS with zero warnings/errors.

- [ ] **Step 7: Commit**

  ```bash
  git add src/components/map/layers/news.ts src/components/map/installMapLayers.ts src/components/map/hooks/useDistrictInteractions.ts tests/unit/newsTimeWindow.test.ts
  git commit -m "feat(map): replace news circle/ring/density layers with Broadsheet Ink pins"
  ```

---

### Task 3: Map Hover Tooltips (News Pin, News Cluster & District Count)

**Files:**
- Modify: `src/lib/mapTooltip.ts:62-70,180-195,355-430`
- Modify: `src/components/map/hooks/useDistrictInteractions.ts:688-705`
- Modify: `tests/unit/tooltip.test.ts:82-125`

**Interfaces:**
- Consumes: `NewsPinTooltipData` (`categoryColor?: string` optional for compatibility).
- Produces: monochrome `renderNewsPinTooltip`, warm-ivory `renderNewsClusterTooltip`, neutral `renderDistrictTooltip` news count.

- [ ] **Step 1: Update `tests/unit/tooltip.test.ts` with failing assertions**

  - Assert `renderNewsPinTooltip` creates NO element with `style.backgroundColor` set.
  - Assert corroboration score `60` renders with `text-slate-300` (and NOT `text-sky-300`).
  - Assert corroboration score `76` renders with `text-emerald-300`, and `isTravelAlert: true` label uses `text-red-300` / `#f87171` (no `amber`).
  - Assert `renderNewsClusterTooltip` uses `text-slate-100` (and NOT `text-sky-300`).
  - Assert `renderDistrictTooltip` news count uses `text-slate-100` (and NOT `text-sky-300`).

- [ ] **Step 2: Run the failing test**

  Run: `cd aparajeyo-bangla && bun test tests/unit/tooltip.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Update `src/lib/mapTooltip.ts` and `useDistrictInteractions.ts`**

  - Make `categoryColor?: string` optional in `NewsPinTooltipData`.
  - In `renderNewsPinTooltip`: drop the colored `dot` span; render plain monochrome category text (`text-slate-200`, `latinCaps(data.language, 'tracking-wider')`); switch `data.corroborationIndex >= 50` class from `'text-sky-300'` to `'text-slate-300'`; switch `isTravelAlert` class from `'text-amber-400'` to `'text-red-300'`.
  - In `renderNewsClusterTooltip`: change `'text-xs font-bold text-sky-300'` to `'text-xs font-bold text-slate-100'`.
  - In `renderDistrictTooltip`: change `news > 0 ? 'text-sky-300 font-medium' : 'text-slate-400'` to `news > 0 ? 'text-slate-100 font-medium' : 'text-slate-400'`.
  - In `src/components/map/hooks/useDistrictInteractions.ts`: stop passing `categoryColor: catMeta.color` into `renderNewsPinTooltip`.

- [ ] **Step 4: Run tests and lint**

  Run: `cd aparajeyo-bangla && bun test tests/unit/tooltip.test.ts && bunx eslint --max-warnings=0 src/lib/mapTooltip.ts src/components/map/hooks/useDistrictInteractions.ts`
  Expected: PASS with zero warnings.

- [ ] **Step 5: Commit**

  ```bash
  git add src/lib/mapTooltip.ts src/components/map/hooks/useDistrictInteractions.ts tests/unit/tooltip.test.ts
  git commit -m "feat(tooltip): neutralize news pin, cluster, and district hover tooltips"
  ```

---

### Task 4: District News Tab, News Pin Drawer & Developing Event Drawer

**Files:**
- Modify: `src/components/drawer/NewsAggregatorTab.tsx`
- Modify: `src/components/drawer/NewsPinDrawer.tsx`
- Modify: `src/components/drawer/DevelopingEventDrawer.tsx`

**Interfaces:**
- Consumes: `NewsCategoryIcon`, `legacyCategoryToNewsCategory` from `@/components/news/NewsCategoryIcon`, `NEWS_CATEGORY_STYLE`, `OUTLET_SCOPE_META`, `getCorroborationMeta` from `@/features/news`, `latinCaps` from `@/i18n/map`.
- Produces: Broadsheet Ink wire-desk UI across all three drawers with zero neon/pink/sky category accents.

- [ ] **Step 1: Refactor `src/components/drawer/NewsAggregatorTab.tsx`**

  - Extend `CategoryOption<Id>` with optional `iconCategory?: ContractNewsCategory`; replace colored `dot()` inside `NewsCategoryFilter` with `<NewsCategoryIcon category={option.iconCategory} size={14} className="shrink-0 text-[var(--hud-text)]" />`.
  - In `LiveNewsDistrictView`:
    - Replace card boxes (`rounded-xl border ... bg-slate-50 shadow-sm space-y-2.5`) with a broadsheet wire-desk list (`divide-y divide-[var(--hud-border)]`) directly on the solid drawer surface; row hover uses subtle `hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04]`.
    - Top dateline kicker: `<NewsCategoryIcon category={props.category} size={13} />` + category label (`latinCaps(language)`) + `·` + precision label + `·` + BST timestamp; if `props.is_travel_alert`, append a 6px burnt-terracotta dot (`bg-[#b43222] dark:bg-[#f87171]`) + `Alert` / `সতর্কতা`.
    - Headline bold (`text-sm font-bold leading-snug`), no `group-hover:text-sky-*`.
    - Right-aligned corroboration score using `corrMeta.textClass` (emerald ≥70, slate <70).
    - Subtle `Open briefing ›` cue in `text-[var(--hud-text-muted)] group-hover:text-[var(--hud-text)]`.
  - In the legacy fallback list:
    - Map each category via `legacyCategoryToNewsCategory(cluster.category)` for `<NewsCategoryIcon />` in both `NewsCategoryFilter` and each row's wire-desk dateline.
    - Replace `sky` coverage pill and `sky` "Read source" link with monochrome hairline slate pill (`border-[var(--hud-border)] text-[var(--hud-text-muted)]`) and ink link (`text-[var(--hud-text)] underline-offset-2 hover:underline`).
    - Keep publisher `outlet.logoColor` dots intact (real publisher brands, not news categories).

- [ ] **Step 2: Refactor `src/components/drawer/NewsPinDrawer.tsx`**

  - Replace header neon-tinted category pill with monochrome broadsheet kicker: `<NewsCategoryIcon category={detail.category} size={14} className="shrink-0 text-[var(--hud-text)]" />` + category label (`latinCaps(language)`) + optional `· ${detail.subcategory}`.
  - Replace amber `is_travel_alert` pill with restrained burnt-terracotta 6px dot + label (`text-[#b43222] dark:text-[#f87171]`, no heavy amber box).
  - Replace `sky` chrome: loading spinner `border-t-sky-500 dark:border-t-sky-400` → `border-t-[var(--lens-news)]`; `Retry` button & "Full Coverage" CTA `bg-sky-600 hover:bg-sky-500 text-white` → `bg-[var(--lens-news)] text-white hover:opacity-90 dark:text-slate-950`; `MapPin` / `Newspaper` icons and `resolved_landmark` → `text-[var(--hud-text-muted)]`; outbound publisher/fact links `text-sky-*` → `text-[var(--hud-text)] underline decoration-slate-400/70 underline-offset-2 hover:decoration-current`.

- [ ] **Step 3: Refactor `src/components/drawer/DevelopingEventDrawer.tsx`**

  - Replace colored category dot on timeline step rows with `<NewsCategoryIcon category={cluster.category} size={12} className="shrink-0 text-[var(--hud-text-muted)]" />`.
  - Neutralize `sky` links (`text-sky-600 dark:text-sky-400`, `text-sky-300 / text-sky-700`) to `text-[var(--hud-text)] underline-offset-2 hover:underline` (and ink icon hover).
  - Neutralize `indigo` National badge (`bg-indigo-500/20 text-indigo-300` / `bg-indigo-50 text-indigo-700 border-indigo-200`) to monochrome slate (`border border-[var(--hud-border)] bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200`).
  - Leave Developing Event tier accents (`#b91c1c` crisis / `#1d4ed8` trending) and selected-step amber border untouched (Part 2 scope).

- [ ] **Step 4: Run verification**

  Run: `cd aparajeyo-bangla && bun run typecheck && bunx eslint --max-warnings=0 src/components/drawer/NewsAggregatorTab.tsx src/components/drawer/NewsPinDrawer.tsx src/components/drawer/DevelopingEventDrawer.tsx && bun run test:unit`
  Expected: PASS with zero warnings/errors.

- [ ] **Step 5: Commit**

  ```bash
  git add src/components/drawer/NewsAggregatorTab.tsx src/components/drawer/NewsPinDrawer.tsx src/components/drawer/DevelopingEventDrawer.tsx
  git commit -m "feat(news): restyle district news tab, pin drawer, and event steps in Broadsheet Ink"
  ```

---

### Task 5: HUD Surfaces — National News Banner, News Time Bar, Map Key (News + Travel) & Final Verification

**Files:**
- Modify: `src/i18n/map.ts` (around line 256, add `news.key.*`)
- Modify: `src/components/hud/NationalNewsBanner.tsx`
- Modify: `src/components/map/NewsTimeBar.tsx`
- Modify: `src/components/hud/MapKeyV2.tsx`
- Modify: `tests/unit/newsIcons.test.ts` (add bilingual `news.key.*` check)

**Interfaces:**
- Consumes: `NewsCategoryIcon` from `@/components/news/NewsCategoryIcon`, `NEWS_PIN_PALETTE` from `@/components/map/newsIcons`, `t`, `latinCaps` from `@/i18n/map`.
- Produces:
  - Bilingual keys in `src/i18n/map.ts`:
    - `'news.key.exact'`: `{ en: 'Exact location', bn: 'সুনির্দিষ্ট স্থান' }`
    - `'news.key.upazila'`: `{ en: 'Upazila area', bn: 'উপজেলা এলাকা' }`
    - `'news.key.district'`: `{ en: 'District-wide', bn: 'জেলা-ব্যাপী' }`
    - `'news.key.cluster'`: `{ en: 'Cluster of stories', bn: 'একাধিক সংবাদ' }`
    - `'news.key.travelAlert'`: `{ en: 'Live travel disruption', bn: 'চলমান ভ্রমণ সতর্কতা' }`

- [ ] **Step 1: Add failing bilingual key test to `tests/unit/newsIcons.test.ts`**

  Assert all 5 `news.key.*` keys exist via `t(key, 'en')` and `t(key, 'bn')`, are non-empty, and do not echo the raw key name.

- [ ] **Step 2: Run the failing test**

  Run: `cd aparajeyo-bangla && bun test tests/unit/newsIcons.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Add `news.key.*` keys in `src/i18n/map.ts`**

  Insert the 5 EN/BN keys listed in Interfaces right after `'news.outletTitle'`.

- [ ] **Step 4: Refactor `src/components/hud/NationalNewsBanner.tsx`**

  - Replace neon-colored category label/dot in expanded list with `<NewsCategoryIcon category={item.category} size={13} className="shrink-0 text-[var(--hud-text)]" />` + ink label (`latinCaps(language)`).
  - Replace sky-blue `Globe2` icon, pill/card label, and expanded header (`text-sky-700 dark:text-sky-300`, `text-sky-700 dark:text-sky-400`) with Broadsheet Ink (`text-[var(--lens-news)]` / `text-[var(--hud-text)]`).

- [ ] **Step 5: Refactor `src/components/map/NewsTimeBar.tsx`**

  - In the `Topics` filter strip, replace the colored `h-2 w-2 rounded-full` dot with `<NewsCategoryIcon category={cat} size={13} className="shrink-0" />` (inherits `--bar-accent` / `--lens-news` automatically when active).

- [ ] **Step 6: Refactor `src/components/hud/MapKeyV2.tsx`**

  - **News section (`map-key-news`):**
    - Add 5 pin anatomy `KeyRow` items using `NEWS_PIN_PALETTE[theme]` miniature swatches:
      - `Exact`: solid ink squircle with crisp rim (`news.key.exact`)
      - `Upazila`: paper-filled squircle with 1.5px ink border (`news.key.upazila`)
      - `District-wide`: hollow rotated paper diamond with 1.5px ink border (`news.key.district`)
      - `Travel Alert`: ink squircle with burnt-terracotta top-right corner pip (`news.key.travelAlert`)
      - `Cluster`: ink circle displaying `formatNumber(12, language)` (`news.key.cluster`)
    - Below a hairline divider (`border-t border-[var(--hud-border)] pt-2`), render a 2-column grid of all 9 `NEWS_CATEGORIES` using `<NewsCategoryIcon category={category} size={13} className="text-[var(--hud-text)]" />`.
  - **Travel section (`travelShowNewsAlerts`):**
    - Replace the legacy `bg-sky-600 border-amber-400` circle with the same miniature Broadsheet Ink squircle + burnt-terracotta top-right corner pip matching the News section and actual Travel map pins.

- [ ] **Step 7: Run full static & unit verification**

  Run: `cd aparajeyo-bangla && bun run typecheck && bun run lint && bun run test:unit`
  Expected: PASS with zero errors across the entire repo.

- [ ] **Step 8: Residual color sweep across touched News surfaces**

  Run: `cd aparajeyo-bangla && grep -rnE "#ec4899|#ef4444|#38bdf8|#0284c7|news-density-circles|news-pins-upazila-ring" src/features/news/constants.ts src/components/map/layers/news.ts src/components/map/installMapLayers.ts src/components/drawer/NewsAggregatorTab.tsx src/components/drawer/NewsPinDrawer.tsx src/components/hud/NationalNewsBanner.tsx src/components/map/NewsTimeBar.tsx src/components/hud/MapKeyV2.tsx src/lib/mapTooltip.ts`
  Expected: zero matches.

- [ ] **Step 9: Commit**

  ```bash
  git add src/i18n/map.ts src/components/hud/NationalNewsBanner.tsx src/components/map/NewsTimeBar.tsx src/components/hud/MapKeyV2.tsx tests/unit/newsIcons.test.ts
  git commit -m "feat(news): update banner, time bar, and News/Travel map keys to Broadsheet Ink"
  ```

- [ ] **Step 10: Visual verification note (Playwright)**

  Verify in a browser / Playwright across EN & BN × Light & Dark (if a live News API or mock fixtures are available):
  1. News overlay (`/?lens=news`): squircle Exact pins, paper Upazila pins, hollow District-wide diamonds, ink clusters, terracotta pip on `is_travel_alert` pins, zero blue density blobs, zero pink dots.
  2. Travel overlay (`/?lens=travel`) with News travel alerts ON: co-rendered News alerts render as Broadsheet Ink squircles/diamonds with terracotta pip (distinct from violet Travel POI circles) and match Travel Map Key.
  3. District News tab & News Pin drawer: broadsheet hairline rows, monochrome icon kickers, no neon pills or sky-blue CTAs.
  4. National News banner, News Time Bar `Topics` strip, and `MapKeyV2` News/Travel sections.
