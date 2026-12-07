# Map UI v2 — Release Notes & Cutover Verification

**Cutover commit range:** Chunks 0–15 on `main` (default UI switched from `v1` to `v2`, keeping `?ui=v1` and `NEXT_PUBLIC_MAP_UI_V2=0` available as instant rollback controls).

---

## 1. User-Facing Changes

- **Calm light-first landing map:** Starts on a clean Carto Positron vector basemap with all 64 clickable districts, muted boundaries, visible OpenStreetMap/CARTO attribution, and zero alert fills or disabled stub controls. Preferences (`ab.theme`, `ab.lang`) persist across reloads via `localStorage`.
- **Single-lens HUD (`Map | Food | News`):** Bottom-centre `LensDock` switches cleanly between exploration modes while `Layers` (`LayersMenu`) controls orthogonal overlays (**Alerts** and **Place names**). On viewports under `500px` height the dock compacts to icon-only buttons with full `aria-label`s; on `<768px` viewports theme/language move into the top-right `⋯` overflow menu.
- **Safety Alerts without visual noise:**
  - Replaced heavy polygon fills and pulsing beacons with crisp severity outlines (`Critical`, `High`, `Advisory`) and non-colour shape+glyph badges (`!` circle, `▲` diamond, `i` square) legible in monochrome/colour-vision deficiency.
  - Added `AlertBell` popover ordered by severity and recency, plus an escalating static banner reserved strictly for `live` critical alerts.
- **Redesigned Food lens (`Map | Food`):**
  - Grouped primary food chips (`All`, `Restaurants`, `Sweets & desserts`, `Cafés & fast food`), `More ▾` popover (housing `<3%` `Street food & tea`, `Other`, all 9 synced backend categories, and v0.4 sort/list controls), `Video reviews` chip, single-line status slot, and a contextual Map key.
  - Single-hue Food pins (`#047857` light / `#34d399` dark) with 5 SDF category glyphs at `>= z13`, video play badges, and an accessible white/ink selection halo.
- **Responsive unified panels & mobile sheet:**
  - Desktop (`>= 768px`): non-modal left column docked below search (`400px` wide at `>= 1024px`, `360px` at `768–1023px`) with synced MapLibre camera padding.
  - Mobile (`< 768px`): bottom sheet with `peek` (`30dvh`), `half` (`60dvh`), and `full` (`92dvh`, capped at `half` when height `< 500px`), draggable and keyboard/button-togglable via its WCAG 2.5.7 handle (`Expand`/`Collapse`). Only `full` enters modal dialog mode (`inert` background + focus trap).
  - Context-aware District (`Overview | Alerts | News | Food`) and Place (`Share`, `Directions`/`Copy coordinates`, `More nearby`, Wikimedia credits, YouTube privacy-enhanced embeds, guest reviews) panels free of `N/A`/`undefined` noise.
- **Unified WAI-ARIA combobox search (`SearchComboboxV2`):**
  - One keyboard-reachable `role="combobox"` indexing all 64 districts (EN & BN regardless of active UI language, NFC-normalized with ZWJ/ZWNJ stripping), loaded food places, and news headlines (`Sample data` tagged), ordered by the active lens with polite result-count announcements.
- **Shareable URL state & History (`/`):**
  - Clean canonical URLs (`lens`, `d`, `place`, `story`, `s`, `g`, `c`, `v=1`, `fd`, `ll`, `z`), never leaking `theme` or `language`, pushing history on selection open so Browser/Android Back closes the panel before leaving `/`.
- **Plain-language EN/BN copy & accessibility:**
  - Centralized bilingual dictionary (`src/i18n/map.ts`) with localized Bengali numerals (`০–৯`), synchronized `<html lang>`, `>= 44×44px` HUD tap targets, single page-level `Escape` priority (`popover → search → panel`), and WCAG 2.2 AA contrast.

---

## 2. QA & Performance Results (`SPEC.md §2.11`)

| Measure | Target | Observed Result |
| --- | --- | --- |
| **Unobstructed canvas (1st load)** | `>= 90%` (`1440×900`), `>= 85%` (`390×844`) | **Passed** in `e2e/qa-v2.spec.ts` (`>= 90%` desktop, `>= 85%` mobile) |
| **HUD zone collisions** | `0` across `375/390/768/1024/1440` × `EN/BN` × `light/dark` × `closed/panel` | **0 collisions** across all **40 combinations** (`docs/map-ui-v2/qa/*.png`) |
| **Accessibility (`axe-core`)** | `0` serious or critical violations | **0 violations** on first load, Food lens, district panel, and mobile `half` sheet |
| **Task flows (`SPEC.md §2.11`)** | Plain map in 1 action; Alerts in Khulna `<= 3`; Street food in Sylhet `<= 4` | **All passed** in Chromium E2E (`e2e/qa-v2.spec.ts`) |
| **Manual keyboard & BN mobile pass** | Full Tab/Arrow/Enter/Escape reachability; mobile BN dark pass | **Verified** via Playwright keyboard & `390×844` BN check |
| **Client JS payload on `/`** | Growth `<= +10%` vs v1 baseline | **`2,466.8 KB` decoded JS on `/` (v2)** across 20 chunks vs **`2,489.5 KB` on `/?ui=v1`** across 31 chunks (**`-22.7 KB` / `-0.91%`**) |

> **Waivers / Notes:** Mobile Lighthouse LCP profiling was not run inside the headless Windows test environment; decoded initial JS size on `/` decreased by `22.7 KB` (`-0.91%`) relative to `?ui=v1` due to lazy-loading `FoodFilterStripV2`, `FoodRankedList`, `DistrictPanelV2`, and `PlacePanelV2`.

---

## 3. Known Issues & Open Product Decisions

- **Sample data labeling (`src/config/dataStatus.ts`):** Priority alerts (`mockData.ts`), district civic overviews, and fallback news (`mockData.ts`) remain marked `'sample'` and explicitly tagged `"Sample data"` / `"নমুনা তথ্য"` until connected to production live feeds; live critical escalation banner stays inactive while alerts are `'sample'`.
- **Native-speaker BN copy review:** Draft Bangla strings outside `SPEC.md §2.6` (documented in `PROGRESS.md`) remain flagged for final editorial sign-off.
- **V1 news drawer & time-bar parity:** V1 preserves the live Contract v2.1 `NewsPinDrawer`, `NewsTimeBar`, and `NationalNewsBanner` (`?ui=v1`); v2 currently exposes mock `newsClusters` in `SearchComboboxV2` and `DistrictPanelV2` (full v1 removal / registry unification happens in Chunks 16–17).

---

## 4. Rollback Plan

v1 code remains intact for one release window. Any user, QA tester, or deployment can revert immediately without code changes:

1. **Per-browser / per-link URL rollback:** Append `?ui=v1` (e.g., `https://host/?ui=v1`). This persists in `sessionStorage['ab.ui']` for that browser tab until overridden by `?ui=v2`.
2. **Global build-time / environment rollback:** Set `NEXT_PUBLIC_MAP_UI_V2=0` (or `false`) and redeploy/rebuild to make `v1` the default for all new sessions again.
