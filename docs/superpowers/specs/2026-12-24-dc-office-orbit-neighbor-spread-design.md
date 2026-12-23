# Unified 3-Tier News Map — DC Office Beat Orbit & Neighbor Pin Spread Design

**Status:** Approved from interactive mockup (`dhaka_unified_neighbor_spread_mock.html`, screenshot confirmed by user).
**Branch / Worktree:** `feat/broadsheet-news-pins` (`/home/bad/Documents/Labs/Hackathon/.worktrees/aparajeyo-bangla-broadsheet-news-pins`)

## 1. Problem & Intent
Live Azure ParadeDB data places all `District-wide` stories for a district on a single coordinate (e.g. 50 stories on Dhaka's centroid `[90.411145, 23.711525]` on Dec 23), and places multiple `Exact`/`Upazila` stories on identical street or upazila coordinates (Dhanmondi 3, Bailey Road 4, Savar 5, Mohammadpur 8, Mirpur 10). Showing opaque grey count circles that cannot split on zoom looks broken to first-time users.

## 2. Approved 3-Tier Design
1. **Tier 1 — `District-wide` news (no street address) → DC Office Anchor + Beat Constellation Orbit**
   - Anchor every district's `District-wide` stories to its **Deputy Commissioner (DC) Office / Collectorate** coordinate (`src/lib/districtOfficeCoords.ts`, covering real DC Office coordinates across districts with deterministic fallback to the incoming district centroid).
   - At Regional zoom (`z ≤ 10`), Supercluster (`clusterMaxZoom: 10`) naturally merges DC Office + beat nodes into a single `news-clusters` circle summing exact story counts (center crest has `colocated_count: 0` so there is zero double-counting).
   - At Metro & Street zoom (`z > 10`), auto-bloom into:
     - Center **DC Office architectural pediment crest** (`news-dc-office-{theme}`) with `"DC OFFICE · <NAME>"` / `"জেলা প্রশাসকের কার্যালয় · <নাম>"` label and top-right total count pill (`50`).
     - Orbiting **Direction 3 colored beat diamonds** (`1` per active category, radius `46` CSS px for `K ≥ 2`, or single right-tethered `[40, -6]` px on a 1-beat quiet day) with top-right Broadsheet Ink count pills (`24`, `14`, `4`, …) and a soft translucent orbital ring.
     - Clicking the DC Office crest opens the District News drawer scoped to all `District-wide` stories; clicking any beat diamond opens it pre-filtered to that beat.
2. **Tier 2 — Unique `Exact` / `Upazila` news (`N = 1`) → Untouched**
   - Rendered at exact `[lng, lat]` with zero offset (`Exact` teardrop tip anchored to `[lng, lat]`, `Upazila` squircle centered).
3. **Tier 3 — Co-located `Exact` / `Upazila` news (`N ≥ 2` within `0.0005°` & same `district_id`)**
   - **`2 ≤ N ≤ 6` (e.g. Dhanmondi 3, Bailey Rd 4, Savar 5):** Separate directly into **individual clickable colored neighbor pins** using **screen-pixel MapLibre `icon-offset`** (never geographic degree jitter — keeps true `[lng, lat]` untouched so pins never collide at z12 and never drift onto wrong blocks at z15.5) backed by a **Soft Halo** (`news-pins-spread-halo` circle layer, drawn once per group). Clicking any separated pin opens `NewsPinDrawer` for that single story directly.
   - **`N > 6` (e.g. Mirpur 10, Mohammadpur 8):** Render as a **Mini Beat Orbit** — crisp dark center count circle (`10`, `8`) surrounded by orbiting colored beat diamonds (`34` CSS px radius) with count badges (`3`, `2`, `2`, `2`, `1`). Clicking center opens all `N` stories; clicking a beat diamond opens that beat's stories.

## 3. Approaches Considered
- **Editorial Desk Dock (HUD chip):** Cleanest streets, but separates district-wide news from the map polygon.
- **Category-Arc Donut Rings:** Good at-a-glance composition, but still renders as a single circle on Old Dhaka and requires clicking to reach individual beats.
- **Broadsheet Live Briefing Card:** Strong first-glance hook, but heavy canvas footprint on mobile.
- **Selected — Unified 3-Tier (DC Office Beat Orbit + Screen-Pixel Neighbor Spread `≤ 6` with Soft Halo + Mini Beat Orbit `> 6`):** Zero opaque grey mega-clusters at z11+, real civic meaning for streetless stories, direct 1-click access to individual stories on shared streets and 1-click beat filtering on large piles, 100% pure MapLibre GL layers.

## 4. Constraints & Non-Goals
- Pure MapLibre GL expressions passing `@maplibre/maplibre-gl-style-spec` `validateStyleMin` for both `'light'` and `'dark'` themes.
- Zero geographic mutation of `Exact`/`Upazila` coordinates (screen-pixel `icon-offset` only).
- Travel lens (`travelShowNewsAlerts: true`) automatically inherits the 3-tier system on travel alerts without leaking non-travel stories.
- Bilingual EN / BN tooltips, DC Office labels, and Map Key entries (and fix BN colocated tooltip copy to avoid calling non-zoomable piles `"ক্লাস্টার"`).
