# Aparajeyo Bangla — অপরাজেয় বাংলা

[![Next.js](https://img.shields.io/badge/Next.js-16.4-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.3-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MapLibre GL](https://img.shields.io/badge/MapLibre_GL-v6-396CB2?logo=maplibre&logoColor=white)](https://maplibre.org/)
[![Hono](https://img.shields.io/badge/Hono-Bun_1.4-E36002?logo=hono&logoColor=white)](https://hono.dev/)
[![PostGIS](https://img.shields.io/badge/PostgreSQL_17-PostGIS_3.5-336791?logo=postgresql&logoColor=white)](https://postgis.net/)
[![Python](https://img.shields.io/badge/Workers-Python_3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](#license--third-party-attributions)

> **Bilingual (`bn` / `en`) civic intelligence, news aggregation, and interactive 64-district geospatial discovery platform for Bangladesh.**

**Aparajeyo Bangla** unites Bangladesh's fragmented regional information ecosystem—civic alerts, verified local news, food spots, hourly weather forecasts & warnings, and planned travel advisories—onto a single, fast, vendor-lock-in-free vector map covering all **8 Divisions**, **64 Districts** (`ADM2_PCODE`), and **507 ADM3 units** (**495 Upazilas + 12 City Corporations**, `ADM3_PCODE`) standardized on **UN OCHA HDX COD-AB v03**.

---

## Table of Contents

- [Vision & Dual-Product Architecture](#vision--dual-product-architecture)
- [Current Implementation Status](#current-implementation-status)
- [System Architecture](#system-architecture)
- [Technology Stack](#technology-stack)
- [Repository Structure](#repository-structure)
- [Getting Started](#getting-started)
- [Live API & Deep Links](#live-api--deep-links)
- [Testing & CI/CD](#testing--cicd)
- [Data Compliance & Engineering Guardrails](#data-compliance--engineering-guardrails)
- [Roadmap](#roadmap)
- [AI Tools, Models & External APIs Disclosure](#ai-tools-models--external-apis-disclosure)
- [License & Third-Party Attributions](#license--third-party-attributions)

---

## Vision & Dual-Product Architecture

Aparajeyo Bangla is designed as two decoupled products backed by a unified **PostgreSQL / PostGIS** data plane:

1. **Product A — News & Official Alerts Intelligence Engine *(Live — Azure + Vercel + Local ML Worker)***
   A Ground News-style bilingual Bangladeshi news aggregator (`FastAPI` + `APScheduler` + `ParadeDB PG 17` + `Next.js 16`) with multi-outlet ingestion, MinHash wire-copy deduplication, cross-lingual Bangla/English clustering (`BAAI/bge-m3`), fact-diff-gated bilingual summaries with inline `[Outlet]` citations, an equal-weight, wire-deduped **Corroboration Index** across factual outlet scopes (`international`, `national`, `local`), incident `event_time` extraction, hierarchical Bangla geocoding (`Landmark → Upazila → District → National`), and a 5-adapter **Official Public-Safety Alerts** pipeline (`bmd-cap`, `bmd-usf-weather`, `usgs-bd-quakes`, `bamis-ag-alerts` PDF+14d TTL, `cirt-cyber-alerts`, `dmp-traffic-alerts`, `rumor-scanner`, `dismislab`, `fact-watch`, and `news-incident-alerts`). Live API: `https://api.aparajeyobangla.live`; Portal: `https://news.aparajeyobangla.live`.
2. **Product B — Interactive Geospatial Map Platform *(This Repository — Live at `https://aparajeyobangla.live`)***
   A WebGL2 64-district vector web map (`Next.js 16` + `MapLibre GL JS v6` + `Hono/Bun`) delivering category-driven overlays (**Food**, **News**, **Official Public-Safety Alerts**, and **Weather**, with Travel POIs planned), rich bilingual pin & district drawers, deep-linkable URL state, and 60fps 24-hour BST Time-Bar Scrubbers.

---

## Current Implementation Status

| Module / Overlay | Status | Summary |
|---|---|---|
| **Food Map Overlay (`overlay=food`)** | **Live End-to-End (v0.4)** | Full vertical stack: Next.js UI (`FoodFilterBar`, `FoodRankedList`, `FoodPinDrawer`, `FoodReviewsSection`) → Hono/Bun RPC SDK (`foodService.ts`) → Hono API (`:8002`/`:8003`) → PostgreSQL 17/PostGIS 3.5 + Valkey 8.1 + Garage S3 + HMAC `imgproxy v4` + Directus 11.17.4 CMS + Python 3.12 Hatchet data workers. Includes district sorting (`most_popular`, `most_viewed`, `top_rated`), view/rating badges, fire-and-forget view tracking, and guest star ratings & moderated reviews. |
| **64-District Interactive Map (`/`)** | **Live UI / Static GeoJSON** | Full-screen MapLibre GL v6 canvas (`BangladeshMap.tsx`) with authentic 64-district GeoJSON boundaries (`0.77 MB`), bilingual EN/BN switching, dark/light Carto themes via `transformStyle`, clustering, and URL deep links (`/?district=`, `/?view=priority`, `/?overlay=food&pin=`). |
| **Editorial Portal (`/home`)** | **Live UI / Mocked Signals** | "Bengal Editorial" showcase featuring a 64-district 3D beveled Three.js WebGL map (`HeroCivicCanvas`), `CivicCalibrationSection`, `SignalContinuitySection`, `CivicPipelineAccordion`, and 8-division `DivisionExplorer`. |
| **Map UI v2 HUD & Unified Panels (`MapHudV2`)** | **Live UI / Hybrid Data** | `SearchComboboxV2` (`role="combobox"`), `LensDock` (`Food \| News \| Alerts` switch), `LayersMenu`, `DistrictPanelV2`, `PlacePanelV2`, `MapKeyV2`, and responsive mobile bottom sheet; civic district overview backed by `dataService.ts` + `mockData.ts` / `dataStatus.ts`. |
| **News Map Overlay (`overlay=news`)** | **Live Contract v2.3 Integrated** | MapLibre `'news-pins'` GeoJSON (`layers/news.ts`, `useNewsPinsSync.ts`, `promoteId: 'id'`, precision-differentiated + 9-category GPU-filtered pins), 24-hour BST Time-Bar Scrubber (`NewsTimeBar`), `NewsPinDrawer`, `NationalNewsBanner`, live district `NewsAggregatorTab`, and `EventSource` SSE (`cluster_upserted`, `national_cluster_upserted`, `cluster_removed`) via `NEXT_PUBLIC_NEWS_API_BASE_URL` (with graceful fallback to `mockData.ts` when unset). |
| **Official Public-Safety Alerts Overlay (`overlay=alerts`)** | **Live Contract v2.3 Integrated** | MapLibre `'alert-pins'` GeoJSON layer (`layers/alerts.ts`, `useAlertsSync.ts`) plotting both localized district pins and anchored National alerts (deterministic golden-angle spiral around Bangladesh's center), dedicated `role="switch"` **Alerts** toggle in `LensDock`, interactive `AlertsFilterStripV2` (`All`, `High Priority`, `National`, 12 `AlertCategory` toggles incl. `unrest` & `law_enforcement`, 4 severity levels, `Filters` popover), `AlertDetailDrawer`, `AlertBell`, `CriticalAlertBanner`, and real-time `alerts:all` SSE (`alert_upserted`, `alert_expired`). |
| **Weather Map Overlay (`overlay=weather`)** | **Live End-to-End** | Full vertical stack: Next.js UI (`WeatherFilterStripV2`, `WeatherTimeBar`, `WeatherTab` in `DistrictPanelV2`, `MapKeyV2` dynamic scales) → Hono/Bun RPC SDK (`weatherService.ts`) → Hono API (`:8004`) → PostgreSQL 17/PostGIS 3.5 + Valkey 8.1 + Python 3.12 Hatchet 3-hour cron worker (`weather_forecast_sync`). Supports Rain Forecast (`rain_level_24h` BMD tiers) and Temperature & Feels-Like Comfort (6 `comfort_tier` levels), 64-district MapLibre `setFeatureState` choropleth, and 60fps in-memory 24-hour BST Time-Bar scrubbing. |
| **Travel & Remaining Forecast Overlays** | **Planned** | Rain & Feels-Like Weather (`overlay=weather`) and official BMD/USGS/BAMIS/DMP/CIRT/fact-check & news-derived public-safety alerts (`overlay=alerts`) are live; Agri Field Outlook, Flood/AQI forecasting, and dedicated Travel POI discovery remain planned. |

---

## System Architecture

```mermaid
flowchart LR
  subgraph Sources["External ToS-Compliant Sources"]
    OSM["Geofabrik OSM PBF"]
    OV["Overture Maps GeoParquet"]
    WIKI["Wikimedia Commons & Wikidata"]
    YT["YouTube Data API v3 (1-unit/call)"]
    OM["Open-Meteo /v1/forecast (CC BY 4.0)"]
  end

  subgraph Workers["Python 3.12 Workers & Hatchet DAGs (uv)"]
    IMP["food_poi_import (osm2pgsql + 50m conflation)"]
    PHO["food_photo_sync (CC0/PD/CC-BY only)"]
    YTI["food_youtube_index (quota ledger + 25d revalidation)"]
    MAT["food_video_match (Bangla trigram index)"]
    WRM["food_cache_warm"]
    WSY["weather_sync (Hatchet 3h cron)"]
  end

  subgraph DataPlane["Dockerized Data, Media & Editorial Plane"]
    PG[("PostgreSQL 17 + PostGIS 3.5 (4 RBAC roles)")]
    VK[("Valkey 8.1 (DB0 API / DB1 Directus)")]
    S3[("Garage S3 v1.0.1 (food-media)")]
    IMG["imgproxy v4 (HMAC 320px / 1280px)"]
    DIR["Directus 11.17.4 CMS (Food Editor RBAC + Flow)"]
  end

  subgraph Serving["API & Next.js 16 Map Platform"]
    API["Hono / Bun Food API (:8002 public / :8003 internal)"]
    WAPI["Hono / Bun Weather API (:8004)"]
    SDK["foodService.ts / weatherService.ts (Hono RPC + 64-LRU ETag)"]
    UI["Next.js 16 + MapLibre GL v6 ('/' Map & '/home' 3D Portal)"]
    MOCK["dataService.ts + mockData.ts (Civic / Priority / News)"]
  end

  OSM & OV --> IMP --> PG
  WIKI --> PHO --> S3
  PHO --> PG
  YT --> YTI --> PG --> MAT --> PG
  OM --> WSY --> PG
  WSY -->|"INCR weather:epoch"| VK
  PG --> API & WAPI
  VK <--> API & WAPI
  S3 --> IMG
  DIR <--> PG
  DIR -->|"food-invalidate Flow (:8003)"| API
  IMP & PHO & MAT -->|"INCR food:epoch"| VK
  MAT --> WRM --> API
  API & WAPI --> SDK --> UI
  IMG --> UI
  MOCK --> UI
```

### Architectural Highlights
- **Track Isolation Boundary:** UI code interacts with the Food domain strictly through the `@/features/food` barrel export (`foodService.ts` + typed Zod/Hono RPC contracts), enforced in CI via `check-boundary.sh`.
- **Epoch-Versioned Caching & Tile Snapping:** `Valkey 8.1` caches responses keyed by `datasetVersion` + monotonic `food:epoch`; arbitrary `bbox` queries snap outward to z12 Web Mercator tiles to bound key cardinality.
- **Least-Privilege PostGIS RBAC:** Separate PostgreSQL roles (`food` owner, `food_api` read-only + reviews, `food_worker` ingestion CRUD, `directus_food` column-scoped editorial overrides with zero `DELETE`).
- **Zero-Hotlink Media Pipeline:** Wikimedia Commons assets are license-vetted, mirrored to **Garage S3**, and served exclusively via HMAC-SHA256-signed **imgproxy v4** URLs (`320px` thumbnails / `1280px` full views).

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend & Visualization** | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5, Tailwind CSS 4, MapLibre GL JS v6, Three.js, Motion, Zustand, Lucide Icons |
| **Food API & Validation** | Bun 1.4.4, Hono 4 (`hc` typed RPC), Zod 4, `@hono/zod-validator`, `postgres`, `ioredis`, `thamen-bhai` (Bangla/Banglish/English moderation) |
| **Data & Media Plane** | PostgreSQL 17, PostGIS 3.5, Valkey 8.1, Garage S3 v1.0.1, imgproxy v4, Directus 11.17.4, `dbmate` |
| **Data Workers & Pipelines** | Python 3.12 (`uv`, `hatchling`), Hatchet workflows, `osm2pgsql`, DuckDB/PyArrow (Overture GeoParquet), `csebuetnlp/normalizer`, `ruff`, `mypy --strict` |
| **Observability & Quality** | OpenTelemetry Metrics (OTLP/HTTP → SigNoz), Sentry (`@sentry/bun` & `sentry-sdk`, privacy-hardened), Prometheus/SigNoz alert rules, Vitest, Pytest, Testcontainers, k6, Gitleaks |

---

## Repository Structure

```text
Aparajeyo_Bangla/
├── .github/workflows/
│   ├── food.yml                 # 10-job Food CI/CD & nightly flake-gate pipeline
│   └── weather.yml              # 5-job Weather CI pipeline (boundary, contract, api, workers, compliance)
├── public/
│   ├── data/                    # Authentic 64-district GeoJSON (bangladesh-districts.geojson)
│   └── maplibre/                # Turbopack-safe MapLibre GL worker bundles (auto-copied)
├── scripts/
│   ├── copy-maplibre-worker.mjs # Copies MapLibre worker assets on install/dev/build
│   ├── build-authentic-geojson.mjs
│   └── validate-food-mocks.mjs
└── src/
    ├── app/                     # Next.js 16 App Router: / (map), /home (3D editorial portal), globals.css
    ├── components/
    │   ├── MapShell.tsx         # Map layout, theme/language orchestration, deep-linking
    │   ├── map/                 # BangladeshMap, layers/{alerts,districts,food,labels,news,priority,weather}.ts, hooks/{useAlertsSync,useDistrictInteractions,useFoodPinsSync,useNewsPinsSync,useWeatherSync}.ts, BstTimeBar, NewsTimeBar, WeatherTimeBar, FoodRankedList, MapControls
    │   ├── hud/                 # MapHudV2, SearchComboboxV2, LensDock, AlertsFilterStripV2, FoodFilterStripV2, WeatherFilterStripV2, AlertBell, CriticalAlertBanner, LayersMenu, MapKeyV2, NationalNewsBanner
    │   ├── drawer/              # DistrictPanelV2, PlacePanelV2, FoodReviewsSection, AlertDetailDrawer, NewsPinDrawer, NewsAggregatorTab, WeatherTab
    │   ├── home/                # HeroCivicCanvas (Three.js), CivicCalibrationSection, SignalContinuitySection, DivisionExplorer
    │   └── shared/              # AparajeyoWordmark
    ├── data/                    # mockData.ts (64-district civic, priority & news fallback mocks)
    ├── lib/                     # alerts.ts, districtPcodes.ts, foodFormat.ts, foodGeo.ts, mapTooltip.ts, mapUrlState.ts, pointInPolygon.ts, reviewerToken.ts, weatherUi.ts
    ├── services/                # foodClient.ts, newsClient.ts, weatherClient.ts (live Food, News/Alerts & Weather singletons), dataService.ts (civic/fallback abstraction)
    ├── store/                   # useMapStore.ts (Zustand global UI, lens, filter & overlay state)
    ├── types/                   # Shared frontend TypeScript definitions
    ├── features/news/           # Contract v2.3 News + Official Alerts API & SSE SDK (ETag cache, BST helpers, types.ts)
    ├── features/weather/        # Self-contained Weather Map vertical
    │   ├── api/                 # Hono/Bun HTTP API (:8004) + route/SDK/type tests
    │   ├── contract/            # Single-source enums.ts, weather_enums.json, Zod schemas, contract.lock
    │   ├── db/migrations/       # PostGIS tables (weather_district_hourly, weather_district_summary)
    │   ├── scripts/             # check-boundary.sh, compliance-grep.sh
    │   ├── workers/             # Python 3.12 Open-Meteo batch sync & Hatchet 3h cron worker
    │   ├── weatherService.ts    # Browser RPC SDK (64-LRU ETag cache, retries, stale-if-error, mock fallback)
    │   └── docker-compose.yml   # Standalone Postgres/PostGIS (:5433) + Valkey (:6382) stack
    └── features/food/           # Self-contained Food Map vertical
        ├── api/                 # Hono/Bun HTTP API (:8002 public, :8003 internal) + tests
        ├── contract/            # Single-source enums.ts, Zod schemas, contract.lock
        ├── db/                  # PostGIS migrations (0001+) & seed scripts
        ├── directus/            # Directus 11.17.4 schema snapshot & RBAC/Flow bootstrap
        ├── observability/       # SigNoz/Prometheus alert rules
        ├── perf/                # k6 load test suite & warm-path profiling
        ├── scripts/             # Dev bootstrap, contract sync, boundary/compliance guards
        ├── testdata/            # Contract mocks, media fixtures, imgproxy test vectors
        ├── workers/             # Python 3.12 Hatchet workers (POI import, photo sync, YT index, video match, cache warm)
        ├── foodService.ts       # Browser RPC SDK (ETag LRU cache, retries, stale-if-error)
        └── docker-compose.yml   # Local Postgres/PostGIS, Valkey, Garage, imgproxy, Directus, Food API
```

---

## Getting Started

### Prerequisites
- **[Bun](https://bun.sh/) `1.4.4+`** (package manager & Food API runtime)
- **Node.js `20+`** (Next.js tooling / worker copy scripts)
- **Docker & Docker Compose** *(required for running the live Food backend stack)*
- **Python `3.12+` & [`uv`](https://docs.astral.sh/uv/)** *(optional, for running Food data workers)*

### 1. Run the Next.js Frontend

```bash
bun install
bun run dev        # Starts http://localhost:3000 (auto-copies MapLibre worker assets)
```

Production build, lint, and full verification:

```bash
bun run typecheck  # TypeScript check (tsc --noEmit)
bun run lint       # ESLint
bun run test:unit  # Unit tests (bun test tests/unit)
bun run build      # Production Next.js build
bun run test:e2e   # Playwright Chromium map smoke suite
bun run verify     # Full pipeline: typecheck → lint → test:unit → build → test:e2e
```

To point the frontend at running Food and News/Alerts API instances (see [`.env.example`](.env.example)), set:

```bash
NEXT_PUBLIC_FOOD_API_BASE_URL=http://127.0.0.1:8002
NEXT_PUBLIC_WEATHER_API_BASE_URL=http://127.0.0.1:8004
NEXT_PUBLIC_NEWS_API_BASE_URL=https://api.aparajeyobangla.live              # or http://localhost:8000 locally
NEXT_PUBLIC_NEWS_PORTAL_BASE_URL=https://news.aparajeyobangla.live               # or http://localhost:3001 locally
```

### 2. Run the Live Food Backend Stack (Optional)

```bash
cd src/features/food
bun install
bun run dev:up     # Generates .env.local secrets, boots Postgres/PostGIS, Valkey, Garage S3, imgproxy & Directus
bun run dev        # Starts Hono Food API on http://127.0.0.1:8002 (internal invalidation on :8003)
```

See [`src/features/food/.env.example`](src/features/food/.env.example) for all environment variables (including optional `YOUTUBE_API_KEY`, `OTEL_EXPORTER_OTLP_ENDPOINT`, and `SENTRY_DSN`).

### 3. Run the Live Weather Backend Stack (Optional)

```bash
cd src/features/weather
docker compose up -d --wait
psql "$DATABASE_URL" -f db/migrations/0001_weather_tables.sql
cd workers && uv run weather-sync          # One-shot Open-Meteo 64-district sync (or `uv run weather-hatchet-worker` for 3h cron)
cd .. && bun run dev:api                   # Starts Hono Weather API on http://127.0.0.1:8004
```

See [`src/features/weather/.env.example`](src/features/weather/.env.example) for Weather Postgres, Valkey, Open-Meteo, and optional `HATCHET_CLIENT_TOKEN` settings.

---

## Live API & Deep Links

### Food API Endpoints (`:8002` Public / `:8003` Internal)

| Method & Path | Description |
|---|---|
| `GET /api/v1/pins?overlay=food` | Fetch food pins nationally (featured), by `district_id` (`^BD\d{4}$`), or by `bbox` (max `2.0°`, snapped to z12 tiles). Supports `category`, `has_video`, `sort` (`default` \| `most_popular` \| `most_viewed` \| `top_rated`), `limit`, weak `ETag`, and `Cache-Control`. |
| `GET /api/v1/pins/food/:id` | Full bilingual `FoodPinDetail` (cuisines, signed `320px`/`1280px` `imgproxy` photos with Wikimedia attribution, curated `youtube-nocookie.com` video embeds, OSM/Overture attribution, `view_count`, and aggregate rating). |
| `POST /api/v1/pins/food/:id/view` | Fire-and-forget view beacon (`204 No Content`) feeding place `view_count` badges and popularity sorting. |
| `GET /api/v1/pins/food/:id/reviews` | Paginated approved guest reviews (`limit`, `offset`), newest first. |
| `POST /api/v1/pins/food/:id/reviews` | Create or update a guest review (`1–5` rating, optional author name & comment) with per-device `reviewer_token`, rate limiting, and content moderation. |
| `GET /api/v1/food/health` | Health check (`200` with `cache: ok\|degraded`, or `503` if PostgreSQL is unreachable). |
| `POST /internal/v1/cache/invalidate` | Internal-only (`:8003`, Bearer token) endpoint incrementing `food:epoch` on Directus editorial updates. |

### News & Official Alerts API Endpoints (Contract v2.6 — Azure / FastAPI)

| Method & Path | Description |
|---|---|
| `GET /api/v1/pins?overlay=news&date=YYYY-MM-DD&mode=day_slice` | Full-day localized `NewsDaySliceFeatureCollection` (`Asia/Dhaka` BST with 2h lookback buffer) for GPU Time-Bar scrubbing and client-side district counts. Supports `ETag` / `304`. |
| `GET /api/v1/pins/news/:id` | Full bilingual `NewsPinDetail` (summary with inline `[Outlet]` citations, `corroboration_index`, `coverage_breakdown`, `fact_attributions`, v2.1+ locality/evidence fields, and `portal_url`). |
| `GET /api/v1/news/clusters?precision=National&date=YYYY-MM-DD` | Paginated nationwide/macro stories rendered in `NationalNewsBanner` (never plotted on Dhaka's centroid). |
| `GET /api/v1/pins?overlay=alerts&mode=day_slice` | GeoJSON `AlertOverlayFeatureCollection` (`pin_type: "alert"`) of active localized official & news-derived alerts (`high_priority_only`, `district_id`, `category`, `severity`). |
| `GET /api/v1/alerts` | Paginated `AlertListResponse` of all active alerts including `National` alerts (`coordinates: null`), plotted via deterministic golden-angle spiral anchors when the Alerts overlay is active. |
| `GET /api/v1/alerts/:id` | Full `AlertDetail` payload rendered in `AlertDetailDrawer` (`title_en/bn`, `summary_en/bn`, severity/urgency/certainty, affected districts, outbound official link, and Portal `/alerts` link). |
| `GET /api/v1/events/stream?channels=news:breaking,alerts:all` | Real-time SSE stream (`cluster_upserted`, `national_cluster_upserted`, `cluster_removed` with `merged_into_id` redirects, `alert_upserted`, `alert_expired`, `Last-Event-ID` replay). Also supports `alerts:high` and `district:{PCODE}`. |

### Weather API Endpoints (`:8004`)

| Method & Path | Description |
|---|---|
| `GET /api/v1/weather/overlay` | All 64 `ADM2_PCODE` district weather summaries plus compact 24-hour `[precip_mm, precip_prob, temp_c, apparent_c, weather_code]` tuples in `Asia/Dhaka` (`+06:00`), backed by Valkey (`weather:overlay:v1`) with PostGIS fallback, weak `ETag` (`W/"weather-<epoch>"`), and `304` revalidation. |
| `GET /api/v1/weather/districts/:pcode` | Full 48-hour hourly forecast series (`hourly_48h`) and deterministic bilingual Rain Outlook (`rain_level_24h`, `next_rain_in_hours`) + Feels-Like Comfort (`comfort_tier`, actual vs apparent °C) verdicts for one `ADM2_PCODE` (`^BD\d{4}$`). |
| `GET /api/v1/weather/health` | Health check (`200` with `db: ok`, `cache: ok\|degraded`, `epoch`, `issued_at`; or `503` if PostgreSQL is unreachable). |

### Map URL Deep Links
- `/?district=<slug>` — Focus a specific district and open its District Intelligence Panel.
- `/?view=priority` — Open the map focused on Priority Alerts.
- `/?overlay=food&district=<ADM2_PCODE>&pin=<uuid>` — Activate the Food overlay, filter by district P-code, and open a specific place drawer.
- `/?overlay=news&date=<YYYY-MM-DD>&time=<HH:mm>&district=<ADM2_PCODE>&pin=<uuid>` — Activate the News overlay at a BST date/time, select the district, and open a specific News cluster drawer.
- `/?overlay=alerts&district=<ADM2_PCODE>` — Activate the Official Public-Safety Alerts overlay (optionally focused on a district).
- `/?overlay=weather&metric=rain|temp&district=<ADM2_PCODE>&hour=<HH>` — Activate the Weather choropleth (`rain` or `temp`, plus `comfort` alias), optionally focus a district `WeatherTab` and scrub to BST hour `HH` (`00`–`23`).
- `/?alert=<uuid>` — Activate the Alerts overlay and open `AlertDetailDrawer` directly for that alert ID.

---

## Testing & CI/CD

### Food API & Script Tests
```bash
cd src/features/food/api
bun run test               # Unit + repository + integration tests (Vitest & bun test)
bun run test:types         # Compile-time contract & Hono RPC type equality tests
bun run test:migrations    # dbmate up/down rollback verification
bun run contract:check     # SHA-256 contract.lock & mock fixture validation
bun run typecheck          # TypeScript check
```

### Python Worker Tests & Static Analysis
```bash
cd src/features/food/workers
uv run ruff check .
uv run mypy --strict .
uv run pytest
```

### Weather API, Contract & Worker Tests
```bash
bun test src/features/weather              # Boundary, contract.lock, formatters, HTTP routes, SDK & RPC type tests
bash src/features/weather/scripts/check-boundary.sh --imports
bash src/features/weather/scripts/compliance-grep.sh

cd src/features/weather/workers
uv run ruff check .
uv run mypy --strict .
uv run pytest
```

### CI/CD Pipelines (`.github/workflows/food.yml` & `.github/workflows/weather.yml`)
Automated GitHub Actions workflows enforce:
1. `boundary` — Prevents cross-track deep imports outside `@/features/food` and `@/features/weather`.
2. `contract` — Validates `contract.lock` SHA-256 hashes, enum parity (TS/SQL/Python/JSON), and Zod schemas.
3. `api` — Unit, Testcontainers/service-container PostGIS + Valkey integration, migration checks, and `ETag`/`304` verification.
4. `harness-compose` & `directus` *(Food)* — Full Docker Compose stack, Directus RBAC, and cache-invalidation Flow checks.
5. `workers` — `ruff`, `mypy --strict`, `pytest`, and Hatchet workflow checks.
6. `compliance` — Automated grep guards (no Google Maps, no client/API Open-Meteo calls, no YouTube `search.list`, no Wikimedia hotlinks) + `gitleaks` secret scanning.
7. `e2e` & `flake-gate` *(Food)* — k6 warm/cold load testing and nightly 10-iteration zero-retry integration stability runs.

---

## Data Compliance & Engineering Guardrails

Aparajeyo Bangla enforces strict legal, quota, and vendor-independence rules in both code and CI:

- **Zero Google Maps / Google Places:** Never scrapes, fetches, caches, or stores Google Maps or Places data. Base POIs originate solely from OpenStreetMap and Overture Maps.
- **1-Unit YouTube Quota Discipline:** Offline workers use strictly `playlistItems.list` and `videos.list` (**1 quota unit/call**, capped by an atomic PostgreSQL daily quota ledger) with 25-day revalidation inside YouTube's 30-day ToS window. Zero `search.list` calls and zero YouTube API calls in user HTTP paths; embeds use `youtube-nocookie.com`.
- **Free-License, Zero-Hotlink Media:** Only CC0, Public Domain, CC-BY, and CC-BY-SA Wikimedia Commons images are ingested, mirrored into Garage S3, and served through HMAC-signed `imgproxy` URLs.
- **ODbL Table Isolation:** ODbL-derived base tables (`places`, `place_photos`) never hold outbound foreign keys to YouTube or UGC tables.
- **Canonical Geographic Identifiers:** Cross-track joins use **HDX COD-AB v03** P-codes (`BDxxxx`) rather than legacy numeric IDs or free-text spellings.
- **Open-Source Infrastructure Choices:** Standardized on **Valkey** (BSD-3) and **Garage S3** (AGPL-3.0) rather than relicensed Redis 8+ or frozen MinIO CE.

---

## Roadmap

- **Phase 1 — Core Map & News Foundation:** Self-hosted Bangladesh `.pmtiles` + Martin MVT + `Noto Sans Bengali` PBF glyphs, Directus outlet registry, Hatchet news ingestion (`Trafilatura`, `RSSHub`, `datasketch` MinHash, `BAAI/bge-m3`), and hierarchical Bangla geocoder (`≥ 70%` sub-district accuracy gate).
- **Phase 2 — Time-Bar News Overlay & Standalone Portal:** Fact-diff-gated bilingual summaries with inline `[Outlet]` citations, Corroboration Index engine, `event_time` extraction, 60fps Dual Date + 24-hour BST Time-Bar Scrubber, SSE push, and standalone News Portal with ParadeDB hybrid search.
- **Phase 3 — Weather, Travel & Food Completion:** Open-Meteo (Weather, Flood, AQI) + BMD bulletin parser with Directus emergency overrides, Travel overlay with auto-routed `is_travel_alert` clusters, and production Food overlay hardening.
- **Phase 4 — Community UGC & Expansion Overlays:** `Better Auth` contributor accounts, UGC photo uploads & moderation, Centrifugo live push, and Civic/Infrastructure, Local Events, Emergency Services, and History & Heritage overlays.

---

## AI Tools, Models & External APIs Disclosure

In the interest of engineering transparency, licensing clarity, and reproducibility, this project discloses all AI tools, machine learning models, and external APIs used during development, currently active in runtime, or planned in the architecture:

### 1. AI-Assisted Development Tools
- **Coding & Documentation Assistants:** AI coding assistants—including **Google Antigravity (Gemini)** and **Claude Code** (configured via [`AGENTS.md`](AGENTS.md) and [`src/features/food/CLAUDE.md`](src/features/food/CLAUDE.md))—were used to assist with architecture planning, TypeScript/Python implementation, test authoring, code review, and documentation. All generated code is verified through automated test suites, strict type checking (`tsc`, `mypy --strict`), linters, and CI compliance gates.

### 2. Live Runtime APIs & NLP Libraries (Currently Active in This Repository)
- **No Runtime LLM Calls in the Live Food Overlay:** The Food Map API and video-matching pipeline operate deterministically using Bangla Unicode normalization (`csebuetnlp/normalizer`), inflection-aware regexes, and per-district trigram inverted indexes—no generative LLM is called at runtime or during MVP video matching.
- **YouTube Data API v3:** Used strictly in offline Python/Hatchet workers (`playlistItems.list` and `videos.list`, 1 unit/call) to index curated Bangladeshi food vlogger channels; frontend playback uses privacy-enhanced `youtube-nocookie.com` iframes.
- **OpenStreetMap (Geofabrik) & Overture Maps:** Base geospatial POI extracts ingested offline.
- **Wikimedia Commons & Wikidata APIs:** Rate-limited (`1 req/s`) offline photo metadata/media lookup mirrored to self-hosted Garage S3.
- **CARTO Vector Basemaps:** Used for current client-side `dark-matter` and `positron` MapLibre styles (prior to self-hosted Protomaps `.pmtiles` + Martin migration).
- **UN OCHA HDX COD-AB v03:** Static administrative boundary polygons and P-code gazetteers.
- **Open-Meteo (`/v1/forecast`, CC BY 4.0):** Invoked exclusively from offline Python workers (`src/features/weather/workers/`) for 64-district 48-hour forecast ingestion; zero client or Hono HTTP calls. Configurable via `OPEN_METEO_API_BASE_URL` and `OPEN_METEO_API_KEY` for commercial tier or self-hosted `open-meteo/open-meteo` (AGPL-3.0) swap before commercial deployment.

### 3. Planned AI/ML Models & External APIs (Product A & Expansion Roadmap)
The following AI models and APIs are specified in the project PRD for upcoming phases and are **not yet active** in the current build:
- **Embeddings:** `BAAI/bge-m3` (MIT, self-hosted via Infinity ONNX) for dense+sparse bilingual news clustering, benchmarked against `Qwen3-Embedding`.
- **LLM Summarization & Extraction:** Cloud LLMs (e.g., **Google Gemini Flash** or **Qwen3.5/3.7 Flash**, with self-hosted `Qwen3-14B/32B` on `vLLM` swap path) routed through `LiteLLM Proxy` + `Instructor`, with prompt/cost tracing in `Langfuse` and CI guardrails via `Promptfoo`.
- **Bangla/English Named Entity Recognition (NER):** `csebuetnlp/banglabert` (CC BY-NC-SA 4.0, strictly non-commercial MVP) benchmarked alongside commercial-safe MIT **`ai4bharat/IndicNER`** and **`urchade/GLiNER`** for pre-commercial swap.
- **Flood, AQI & Maritime Weather APIs (Planned):** **Open-Meteo Flood & Air Quality APIs** and **Bangladesh Meteorological Department (BMD)** maritime/river-port bulletins.

---

## License & Third-Party Attributions

### Source Code License
This repository's original source code is licensed under the **MIT License**.

```text
MIT License

Copyright (c) 2026 Aparajeyo Bangla Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Open Data & Third-Party Component Notices
- **OpenStreetMap & Overture Maps:** Map and POI data © OpenStreetMap contributors ([ODbL 1.0](https://opendatacommons.org/licenses/odbl/)) and Overture Maps Foundation (CDLA-Permissive-2.0 / ODbL-derived subsets). ODbL base tables remain isolated from first-party UGC and YouTube metadata.
- **Wikimedia Commons:** Mirrored venue photography retains original creator attribution and free-culture licenses (`CC0`, `Public Domain`, `CC-BY`, `CC-BY-SA`), displayed in the Food Pin Drawer.
- **Administrative Boundaries:** Derived from UN OCHA HDX COD-AB v03 (Bangladesh) and Bangladesh Bureau of Statistics (BBS) P-codes.
- **Infrastructure & Model Licensing Boundaries:** Self-hosted upstream images (`Garage` S3 / `ParadeDB` / `RSSHub` under AGPL-3.0; `Directus` under MSCL 1.0; `Sentry` under FSL-1.1) are run unmodified with documented permissive swap paths (`SeaweedFS`, `Meilisearch`, `Payload CMS v3`, `GlitchTip`, and MIT `IndicNER`/`GLiNER` replacing non-commercial `BanglaBERT`) prior to any commercial deployment.
