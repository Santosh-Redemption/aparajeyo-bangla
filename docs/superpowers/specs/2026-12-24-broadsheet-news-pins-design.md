# Broadsheet Ink News Pins & Overlay UI — Design Spec

**Date:** 2026-12-24  
**Scope:** Part 1 — Replace legacy News pins, clusters, density blobs, and neon/pink category UI across every overlay where News appears (`News` lens and co-rendered `Travel` overlay alerts).  
**Status:** Ready for approval (builder check complete).

---

## 1. Intent & Why

Today, the News overlay and its co-rendered appearance inside the Travel overlay suffer from an "AI slop" visual language:

- **9-color neon Tailwind rainbow** (`src/features/news/constants.ts`): hot pink Politics (`#ec4899`), bright red Crime (`#ef4444`), cyan Transport (`#38bdf8`), violet Economy (`#8b5cf6`), etc. The same neon hex values leak into map pins, District News cards, the News Pin drawer, National News banner, News Time Bar, Developing Event drawer, Map Key, and hover tooltips.
- **Legacy blue blobs**: `news-density-circles` (translucent sky-blue district centroid circles) and `#0284c7` sky-blue `news-clusters` remain from before Map UI v2.
- **Target-ring pin art**: `news-pins-upazila-ring` draws an oversized 13px translucent circle around a 5.5px dot; `news-pins-district` draws a white dot with a thick pink/red stroke.

The goal is a calm, authoritative **Broadsheet Ink & Warm Paper** editorial system across **every surface** where News pins or News categories render — on both the **News overlay** and the **Travel overlay** (when co-rendered News travel alerts are enabled).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Apply a single visual language (**Broadsheet Ink & Warm Paper**) to News pins, clusters, hover tooltips, map key, and all News category UI across both `lens === 'news'` and `lens === 'travel' && travelShowNewsAlerts`.
- Eliminate all neon, hot-pink, and rainbow category colors from News and Travel overlays.
- Remove `news-density-circles` and `news-pins-upazila-ring`.
- Represent all 9 `NewsCategory` values with domain-accurate monochrome icons shared identically between MapLibre Canvas 2D pins and React UI.
- Communicate location precision (`Exact`, `Upazila`, `District-wide`) through pin shape and fill rather than concentric target rings.
- Flag `is_travel_alert === true` consistently with a restrained burnt-terracotta (`#b43222` light / `#f87171` dark) corner pip on map pins and inline alert dot in lists/drawers.

### Non-Goals
- Relocating Developing Events out of `LayersMenu` (deferred to Part 2).
- Changing News API contracts, GeoJSON properties, clustering thresholds, URL parameters, or data-fetching hooks.
- Redesigning Food, Weather, or Official Public-Safety Alert pins (only Travel overlay's co-rendered News travel alert pins and the corresponding Travel Map Key row change).

### Anti-Goals
- No hot pink, neon cyan, or multi-color rainbow category pills anywhere in News or Travel overlays.
- No concentric halo/target rings around resting pins.
- No blurry centroid density blobs underneath pins.
- No ambiguous icons (for example: no `+` cross that resembles map zoom, no 3-bar chart that resembles signal strength, no wrench that resembles settings, no shield that resembles antivirus, no Greek temple that resembles a bank).
- No pulsing or looping animations (per `docs/map-ui-v2/SPEC.md §2.4` and `docs/map-ux/PRD.md` decision 26).

---

## 3. Constraints

- **WCAG 2.2 AA contrast:** All map pin colors and `--lens-news` must meet ≥ 3:1 contrast against both Carto Positron land (`#f2f2f2`) and Dark Matter land (`#262626`). `tests/unit/tokens.test.ts` enforces this automatically. UI text must meet ≥ 4.5:1 on its surface.
- **Bangla typography:** Never apply `uppercase` or `tracking-*` to Bangla (`bn`) text (`SPEC.md §2.5`); always gate uppercase styling with `latinCaps(language)`.
- **Bilingual EN/BN parity:** All labels, counts (`formatNumber`), and alerts work in English and Bangla without attaching Bangla case suffixes to dynamic names.
- **Node-safe layer builders:** `buildNewsLayers` must remain pure with zero DOM access. Canvas 2D pin baking must be guarded by `typeof document !== 'undefined'`.
- **Safe tooltip rendering:** `renderNewsPinTooltip` and `renderNewsClusterTooltip` must strictly use `textContent` and safe DOM creation (never `innerHTML`) and remain compatible with `FakeDocument` (`createElement`-only mock) in `tests/unit/tooltip.test.ts`.
- **Map UI v2 layout invariants:** Zero HUD zone collisions, no `backdrop-filter` on drawers/panels, 44×44px minimum touch targets on mobile.
- **Event Story Mode dimming:** When `developingEventActive` is true, `installMapLayers.ts` must continue dimming background news pins, clusters, alert pips, and labels by `eventDimFactor = 0.2`.

---

## 4. Approaches Considered

Three Nano Banana / vector visual directions were explored:

1. **Direction A — Editorial Indigo (Single-Hue + Glyphs)**  
   Single `#4338ca` indigo teardrop/squircle/circle pins matching Food/Travel v2, with monochrome slate drawer chips. *Trade-off:* Consistent with existing lens hues, but felt closer to a generic SaaS map than high-craft journalism.
2. **Direction B — Broadsheet Ink & Warm Paper *(Selected)***  
   Matte charcoal-ink (`#172026` light / `#f4f1ea` dark) squircle dispatch markers for `Exact`, warm-paper outlined squircles for `Upazila`, hollow rotated diamonds for `District-wide`, burnt-terracotta (`#b43222` / `#f87171`) corner pip strictly for `is_travel_alert`, and hairline-ruled wire-desk drawer rows. *Trade-off:* Steps away from indigo on the News lens, but delivers the calmest, most authoritative editorial hierarchy and removes all rainbow clutter. Chosen by the user, with upgraded domain-accurate icons for all 9 categories.
3. **Direction C — Muted 3-Tone Cartographic**  
   Collapsed 9 categories into 3 muted tones (Brick / Slate Navy / Stone) with dot-prefixed cards. *Trade-off:* Preserved low-zoom safety vs. civic color coding, but the user preferred Direction B's cleaner monochrome broadsheet ink aesthetic with expressive, accurate icons.

---

## 5. Decided Design

### 5.1 Design Tokens & Category Metadata

**Files:** `src/styles/mapTokens.ts`, `src/app/globals.css`, `src/features/news/constants.ts`

- **`--lens-news` / `MAP_TOKENS.*.lensNews`:**
  - Light: `#172026` (contrast ~14.7:1 on `#f2f2f2`; white dock label `#ffffff` on `#172026` = 16.4:1).
  - Dark: `#f4f1ea` (contrast ~13.5:1 on `#262626`; dark dock label `#020617` on `#f4f1ea` = 17.5:1).
- **Internal News pin palette constants:**
  - Light: ink `#172026`, paper `#faf8f4`, rim `#ffffff`, alert pip `#b43222`.
  - Dark: ink `#f4f1ea`, paper `#14191f`, rim `#0b0f14`, alert pip `#f87171`.
- **`NEWS_CATEGORY_STYLE` (`src/features/news/constants.ts`):**
  - Remove the 9 neon hex colors.
  - Keep `label_en`, `label_bn`.
  - Add canonical `icon: NewsCategoryIconId` referencing the 9 approved icons.
  - Set `color` to neutral Broadsheet Ink (`#172026`) so no external or legacy caller can accidentally render neon pink/red/cyan while migrating.

### 5.2 Canonical 9-Category Icon Set (Single Source of Truth)

Grounded against actual keyword definitions in `News/backend/app/pipeline/classifier.py` and approved via interactive specimen (`/home/bad/.gemini/antigravity/brain/9ce0ca21-41f3-40b4-bcfd-500184adfa3a/news_icon_specimen.html`):

| `NewsCategory` | Icon ID | Silhouette | Domain Coverage |
| --- | --- | --- | --- |
| `politics` | `Vote` | Ballot card entering ballot box | Elections, parliament, cabinet, rallies |
| `crime` | `Siren` | Police beacon with radiating rays | Arrests, RAB/police raids, crime scenes |
| `transport` | `BusFront` | Front-view transit bus | Roads, metro, rail, riverways, bridges |
| `weather_disaster` | `CloudLightning` | Storm cloud with lightning bolt | Cyclones, floods, heatwaves, quakes, fires |
| `economy` | `Banknote` | Paper currency bill | Taka, markets, prices, central bank, trade |
| `civic` | `Building2` | Municipal city skyline | City Corp, WASA, power/gas, urban services |
| `health` | `HeartPulse` | Heart with ECG pulse cutout | Hospitals, doctors, dengue, clinics |
| `education` | `GraduationCap` | Mortarboard cap | Universities, board exams, schools |
| `other` | `Newspaper` | Folded broadsheet dispatch | Culture, sports, general dispatches |

**Architecture (filled 24×24 silhouettes, matching `src/components/map/icons.ts`):**
- Use the **custom filled 24×24 SVG silhouettes** from the approved specimen (not thin-stroke Lucide line icons), so glyphs stay bold and legible at 13–16px on both Canvas 2D map pins and React drawers.
- Define the canonical paths once in `src/components/map/newsIcons.ts` alongside Canvas 2D pin baking helpers (`ctx.fill(new Path2D(d), 'evenodd')`; for `HeartPulse`, draw the heart onto an offscreen glyph canvas and punch out the ECG zigzag stroke with `globalCompositeOperation = 'destination-out'` so cutouts stay transparent on every pin surface) and `registerNewsMapIcons(map, theme)`.
- Export a thin React component `<NewsCategoryIcon category={...} size={...} className={...} />` reading from the exact same definitions (with a per-instance unique `<mask id>` for `HeartPulse` so multiple icons on the page never collide) so map pins and React UI stay 100% identical.

### 5.3 MapLibre Layers & Interactions (News Overlay + Travel Overlay)

**Files:** `src/components/map/layers/news.ts`, `src/components/map/newsIcons.ts`, `src/components/map/installMapLayers.ts`, `src/components/map/hooks/useDistrictInteractions.ts`

Both `lens === 'news'` and `lens === 'travel' && travelShowNewsAlerts` render from the same `news-pins` GeoJSON source and `buildNewsLayers` specs, so replacing these layers updates both overlays simultaneously.

- **Removed layers:**
  - `news-density-circles` (removed from `buildNewsLayers`, `installMapLayers.ts`, and `useDistrictInteractions.ts`).
  - `news-pins-upazila-ring` (removed from `NEWS_PIN_LAYER_IDS`, `buildNewsLayers`, `installMapLayers.ts`, and `useDistrictInteractions.ts`).
- **Clusters (`news-clusters`, `news-cluster-count`):**
  - Stepped circles (`15 / 19 / 24` px at `<10 / 10+ / 30+`), fill `tokens.lensNews` (`#172026` light / `#f4f1ea` dark), 2px contrasting stroke (`#ffffff` light / `#0b0f14` dark).
  - Count text (`Open Sans Bold`, 11px): `#faf8f4` light / `#172026` dark.
- **Selection / hover halo (`news-pins-selected-halo`):**
  - Subtle circle layer behind unclustered pins, visible only on `feature-state.selected` (or subtle hover), using `tokens.selectionRing` + `tokens.selectionHalo` (replacing the legacy `#fbbf24` amber outline).
- **Composite Canvas 2D pin images (`pixelRatio: 2`, base 56×56px canvas → 28×28 CSS px, scaled cleanly by zoom & hover/selected via `icon-size`):**
  - `news-pins-district` (`symbol`): image `news-pin-district-{theme}` — hollow warm-paper rotated diamond with 2px ink border (`location_precision === 'District-wide'`).
  - `news-pins-upazila` (`symbol`): image `news-pin-upazila-{category}-{theme}` — paper-filled squircle with 2px ink border and ink category glyph (`location_precision === 'Upazila'`).
  - `news-pins-exact` (`symbol`): image `news-pin-exact-{category}-{theme}` — solid ink squircle with 1.8px rim, subtle drop shadow, and contrasting category glyph (`location_precision === 'Exact'`).
  - `news-pins-alert-pip` (`symbol`): image `news-alert-pip-{theme}` — restrained burnt-terracotta dot (`#b43222` light / `#f87171` dark) with contrasting rim, offset top-right. Filter: `['all', ...filters.allUnclustered, ['==', ['get', 'is_travel_alert'], true]]`. On the Travel overlay (which filters `news-pins` to `is_travel_alert === true`), every co-rendered News travel alert renders as a Broadsheet Ink squircle/diamond with its category glyph and terracotta corner pip — clearly distinct from violet Travel POI circles.
  - `news-pins-label` (`symbol`, `minzoom: 11.5`): localized headline, `text-offset: [0, 1.55]` to clear squircle bottoms cleanly.
- **Icon registration lifecycle:** `registerNewsMapIcons(map, theme)` runs inside `installMapLayers` (and on theme swap) so all baked pin images survive style changes.
- **Interactions (`useDistrictInteractions.ts`):**
  - Hover & click hit-testing checks `news-pins-alert-pip`, `news-pins-exact`, `news-pins-upazila`, `news-pins-district`, `news-clusters`.
  - Remove `news-pins-upazila-ring` and `news-density-circles` from hit-test arrays.
  - Clicking a district polygon while `lens === 'news'` continues opening the district panel on the News section (per `SPEC.md §2.2`).
- **Event Story Mode dimming (`installMapLayers.ts`):**
  - Apply `eventDimFactor` (`0.2` when `ctx.developingEventActive`, else `1`) to `icon-opacity` on `news-pins-exact`, `news-pins-upazila`, `news-pins-district`, `news-pins-alert-pip`; `circle-opacity`/`circle-stroke-opacity` on `news-clusters`; `text-opacity` on `news-cluster-count` and `news-pins-label`.

### 5.4 Complete UI Surface Replacement

Every surface displaying News categories or pins is updated:

1. **District News Tab — `src/components/drawer/NewsAggregatorTab.tsx`**
   - `NewsCategoryFilter`: replace colored dot with monochrome `<NewsCategoryIcon />`.
   - `LiveNewsDistrictView`: replace card boxes and neon category pills with a **broadsheet wire-desk list**: solid drawer surface, hairline `divide-y` dividers between rows, monochrome top dateline kicker (`[NewsCategoryIcon] POLITICS · EXACT · 14:20 BST`, using `latinCaps(language)`), restrained burnt-terracotta dot + `Alert` / `সতর্কতা` when `is_travel_alert`, crisp bold headline, right-aligned calm emerald/slate corroboration score (`86/100`), subtle `Open briefing ›` cue.
   - Legacy fallback list (when `liveDistrictFeatures === null`): align to the same broadsheet wire-desk row style, mapping legacy categories (`Disaster` → `weather_disaster`, `Infrastructure` → `civic`, `Politics` → `politics`, `Economy` → `economy`, `Crime` → `crime`, `Local` → `other`) to `<NewsCategoryIcon />`, and neutralize the `sky` coverage pill / "Read outlets" link to Broadsheet Ink / slate hairline. Keep real publisher `outlet.logoColor` dots.
2. **News Pin Drawer — `src/components/drawer/NewsPinDrawer.tsx`**
   - Header category badge: replace neon-tinted pill with monochrome broadsheet kicker (`<NewsCategoryIcon />` + category label + optional `· subcategory`).
   - `is_travel_alert` badge: replace amber pill with restrained burnt-terracotta dot + label (`#b43222` light / `#f87171` dark).
   - Neutralize drawer `sky` chrome (`Retry` button, loading spinner top border, `MapPin` / `Newspaper` icons, `resolved_landmark`, outbound citation/source links, and "Full Coverage" primary button) to Broadsheet Ink (`bg-[var(--lens-news)] text-white dark:text-slate-950` for primary CTA; ink/slate with underline on hover for links).
3. **Shared News Badges — `src/features/news/constants.ts`**
   - `getCorroborationMeta`: keep calm emerald for ≥70; switch the `50–69` band from `sky` to calm slate (`text-slate-700 dark:text-slate-300` / `iconClass` slate) to eliminate stray blue pills/text.
   - `OUTLET_SCOPE_META` (`Intl` / `National` / `Local`): neutralize `indigo`/`sky`/`amber` pills to restrained monochrome broadsheet tags (subtle slate border/tint with high-contrast ink text).
4. **National News Banner — `src/components/hud/NationalNewsBanner.tsx`**
   - Replace neon-colored category label/dot in expanded list with monochrome `<NewsCategoryIcon />` + ink label (`latinCaps(language)`).
   - Neutralize sky-blue globe icon/header accents to match Broadsheet Ink (`var(--lens-news)` / `var(--hud-text)`).
5. **News Time Bar — `src/components/map/NewsTimeBar.tsx`**
   - `Topics` filter strip: replace colored dots with monochrome `<NewsCategoryIcon />`. Active chip accent automatically inherits `--lens-news`.
6. **Map Key — `src/components/hud/MapKeyV2.tsx`**
   - **News section:** add pin anatomy rows (`Exact` solid ink squircle, `Upazila` paper-filled ink-bordered squircle, `District-wide` hollow diamond, `Travel Alert` terracotta pip, `Cluster` ink circle) plus a 2-column grid of all 9 `<NewsCategoryIcon />` glyphs.
   - **Travel section (`travelShowNewsAlerts`):** replace the legacy sky-blue circle with amber border with a miniature Broadsheet Ink squircle + burnt-terracotta corner pip so the Travel legend matches what renders on the Travel map.
7. **Developing Event Drawer — `src/components/drawer/DevelopingEventDrawer.tsx`**
   - Replace colored category dots on timeline step rows with monochrome `<NewsCategoryIcon />`.
   - Neutralize `sky` links and `indigo` National badge to Broadsheet Ink / monochrome slate tag. Leave Developing Event tier accents (`crisis` `#b91c1c`, `trending` `#1d4ed8`) and selected-step amber border untouched (Part 2 scope).
8. **Map Hover Tooltips — `src/lib/mapTooltip.ts`**
   - `renderNewsPinTooltip`: replace colored category dot with clean monochrome category text (no inline neon `backgroundColor` dot; keep `categoryColor` optional in `NewsPinTooltipData` for backwards compatibility with existing callers/tests). Switch corroboration `50–69` from `text-sky-300` to `text-slate-300` to match `getCorroborationMeta`. Keep calm terracotta accent text when `isTravelAlert` is true.
   - `renderNewsClusterTooltip`: replace `text-sky-300` with crisp warm-ivory broadsheet heading (`text-slate-100`).
   - `renderDistrictTooltip`: switch district news count from `text-sky-300` to `text-slate-100`.
9. **Lens Dock — `src/components/hud/LensDock.tsx` + `src/features/map/registry.ts`**
   - Inherits updated `--lens-news` automatically via `bg-[var(--lens-news)] text-white dark:text-slate-950`.

---

## 6. Left to the Builder

- Exact zoom-stop `icon-size` interpolation curve (for z6 / z12 / z16, hover, and selected) and exact Canvas 2D shadow blur/offset tuned for crispness on 1× and 2× displays.
- Exact `icon-offset` of `news-pins-alert-pip` so the terracotta pip sits cleanly on the top-right corner of Exact squircles, Upazila squircles, and District-wide diamonds across zoom levels.
- Exact subtle hover background tint on wire-desk rows in Light and Dark mode.
- Unit tests (`tests/unit/tokens.test.ts`, `tests/unit/newsTimeWindow.test.ts`, `tests/unit/tooltip.test.ts`, plus a focused test verifying all 9 `NEWS_CATEGORIES` have icon geometry, no neon colors remain in `NEWS_CATEGORY_STYLE`, and `buildNewsLayers` omits `news-density-circles` and `news-pins-upazila-ring`).
- Visual verification via Playwright screenshots (EN/BN × Light/Dark) covering: News overlay, Travel overlay with News travel alerts ON, District News tab, News Pin drawer, National News banner, News Time Bar topics strip, and Map Key.

---

## 7. Calls Settled After Builder Check

- **Filled 24×24 SVG silhouettes** from the approved specimen (not thin-stroke Lucide line icons), matching `src/components/map/icons.ts` for crisp rendering at 13–16px.
- **`getCorroborationMeta` & `OUTLET_SCOPE_META` neutralized** (removing stray `sky`/`indigo`/`amber` badges inside News surfaces; keeping calm emerald for ≥70 corroboration).
- **Drawer & tooltip `sky` chrome neutralized** to Broadsheet Ink / slate; real publisher `outlet.logoColor` dots kept in legacy fallback.
- **Developing Event tier colors left for Part 2** (`crisis` `#b91c1c` / `trending` `#1d4ed8` and selected-step amber border untouched; only News category dots, `sky` links, and `indigo` National badge updated in `DevelopingEventDrawer.tsx`).
- **`--lens-news` switched to Broadsheet Ink** (`#172026` light / `#f4f1ea` dark) so active dock pill, time bar, clusters, and pins match.

### 7.1 Visual Iteration — Direction 3: Signal Hierarchy (Solid High-Contrast Inks + Soft Frosted Clusters)

Live inspection against Azure DB data progressed through two visual passes:
- Initial monochrome Broadsheet Ink (`#faf8f4` Upazila squircles) camouflaged into Positron Light at `z7–z8`.
- Direction 2 (matte charcoal `#1c252c` / `#232d37` stamps with thin top crown) still lacked punch against Dark Matter's dark land and kept solid clusters too visually loud.

Approved replacement (**Direction 3** from `news_pin_directions_mock.html`) keeps drawers, banners, and list badges monochrome Broadsheet Ink (`NEWS_CATEGORY_STYLE[cat].color === '#172026'`), while upgrading **map pins** and **Map Key swatches** to solid high-contrast print inks, larger pure-white icons, 3-tier priority sizing, and soft frosted clusters:
- **Pin fills (`NEWS_CATEGORY_PIN_FILL`):**
  - `crime`: `#b91c1c` (light) / `#dc2626` (dark)
  - `weather_disaster`: `#b45309` (light) / `#c25e0a` (dark)
  - `politics` & `civic`: `#1e40af` (light) / `#2563eb` (dark)
  - `transport`: `#0e7490` (light) / `#0d7c96` (dark)
  - `economy` & `health`: `#047857` (light) / `#04845f` (dark)
  - `education` & `other`: `#475569` (light) / `#64748b` (dark)
- **Rim & glyph:** Pure white `#ffffff` icons; crisp `#ffffff` (light) / `#f1f5f9` (dark) outer rims (`lineWidth: 4`); subtle outer halo on high-signal beats (`crime`, `weather_disaster`).
- **Precision shapes (`pixelRatio: 2`, generous shadow padding):** `Exact` teardrop (`88×100`), `Upazila` squircle (`88×88`), `District-wide` rotated diamond (`92×92`).
- **3-tier priority sizing (`buildNewsPinIconSizeExpression`):** pure zoom + feature-property expression (`z6 → z10 → z14`): High signal (`crime`, `weather_disaster`, `is_travel_alert`, `corroboration_index >= 75`) `1.04 → 1.14 → 1.28`; Standard (`politics`, `civic`, `transport`) `0.90 → 1.00 → 1.14`; Quiet (`economy`, `health`, `education`, `other`) `0.78 → 0.86 → 0.98`.
- **Soft Frosted Clusters:** light `#f8fafc` fill / `#1e293b` ring / `#0f172a` text; dark `#161e27` fill / `#cbd5e1` ring / `#f8fafc` text (`13/17/21` px, `2.4px` stroke, `0.92` opacity).
- **Travel alert pip:** `#dc2626` (light) / `#f87171` (dark), offset per shape (`Exact [10, -13.5]`, `District-wide [9, -9]`, `Upazila [11.5, -11.5]`).

### 7.2 Congestion Handling — Option 4 Hybrid (Adaptive Sizing + Lead `+N` Stacks + In-Place Spiderfy)

Following live Dhaka metro review (`news_congestion_options_mock.html`), pure `z15` clustering hid beats behind blank numbered circles while dense landmarks still felt crowded. Approved replacement (**Option 4 Hybrid**):
- **Collision cells (`prepareHybridNewsFeatures`, `0.0022°` ~240m):** co-located non-National pins collapse into one **Lead Story Icon** (highest category priority, travel alert, corroboration, recency) paired with a crisp dark/light **`+N` capsule pill** (`news-pins-stack-badge`).
- **Lead-icon clusters (`clusterMaxZoom: 11`, `clusterRadius: 34`):** MapLibre `clusterProperties` compute `leadRank` and `sumStack`, so `news-clusters` and `news-cluster-count` render real Lead Story icons + `+N` pills instead of blank numbered circles.
- **In-place interaction:** clicking a small stack (`<= 6` stories) toggles radial **spiderfy fan-out** at the current zoom with dashed `news-spider-lines` connectors; clicking a large stack (`> 6`) opens the **District News drawer** directly.
- **Adaptive neighbor sizing (`density_scale`):** nearby distinct landmarks (`<= 0.020°`) shrink gently (`1.0` isolated, `0.85` at 2 neighbors, `0.74` at 3+ neighbors; collapsed stacks floor at `0.90` / `1.0`).
- **Pip placement:** travel alert pip shifts cleanly to the top-left corner whenever `stack_extra >= 1` so it never collides with the top-right `+N` pill.
