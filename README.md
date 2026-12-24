<div align="center">

# Aparajeyo Bangla — অপরাজেয় বাংলা

**Verify what is happening across all 64 districts of Bangladesh in 60 seconds—corroborated news from over 100 outlets, developing crises, official alerts, 48h weather, local food & travel discovery, and Ora AI (`bn` / `en`) on one live vector map.**

[![Next.js](https://img.shields.io/badge/Next.js-16.4-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.3-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MapLibre GL](https://img.shields.io/badge/MapLibre_GL-v6-396CB2?style=flat-square&logo=maplibre&logoColor=white)](https://maplibre.org/)
[![Hono](https://img.shields.io/badge/Hono-Bun_1.4.4-E36002?style=flat-square&logo=hono&logoColor=white)](https://hono.dev/)
[![PostGIS](https://img.shields.io/badge/PostgreSQL_17-PostGIS_3.5-336791?style=flat-square&logo=postgresql&logoColor=white)](https://postgis.net/)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg?style=flat-square)](#license--attributions)

<p>
  <a href="https://aparajeyobangla.live">Live Map</a> ·
  <a href="https://news.aparajeyobangla.live">News Portal</a> ·
  <a href="https://api.aparajeyobangla.live">News API</a> ·
  <a href="https://github.com/Santosh-Redemption/news">News Engine Repo</a>
</p>

<p>
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#technology-stack">Tech Stack</a> ·
  <a href="#repository-structure">Structure</a> ·
  <a href="#getting-started">Getting Started</a> ·
  <a href="#api-reference--map-deep-links">API &amp; Deep Links</a> ·
  <a href="#testing--ci">Testing &amp; CI</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#license--attributions">License</a>
</p>

<br />

<img src="docs/assets/aparajeyo-demo.gif" alt="Aparajeyo Bangla 64-district live map showing corroborated news, official public-safety alerts, 48h district weather, and food discovery" width="100%" />

<p><sub>Live walkthrough: 64-district news &amp; developing crises, official alerts, 48h district weather, and local food discovery.</sub></p>

</div>

---

## Overview

When a crisis, roadblock, flood warning, or local discovery question hits Bangladesh, useful facts sit scattered across undated Facebook posts, single-outlet spin, YouTube vlogs, and buried official portals. **Aparajeyo Bangla** brings **over 100 Bangladeshi news outlets** (`0–100` Corroboration Index & multi-day developing timelines), **official safety & fact-check alerts** (`BMD`, `USGS`, `BAMIS`, `CIRT`, `DMP`, `Rumor Scanner`, `Dismislab`, `FactWatch`), **48-hour district weather**, **local food discovery & community threads**, **domestic travel discovery**, and the **Ora (`অরা`) bilingual AI companion** onto one vendor-independent vector map—covering all **8 Divisions**, **64 Districts** (`ADM2_PCODE`), and **507 Upazilas and City Corporations** (`ADM3_PCODE`) with Bangla-first (`bn` / `en`) localization.

**Try it in 1 click:** [Live News & Developing Crises](https://aparajeyobangla.live/?lens=news) · [Official & Fact-Check Alerts](https://aparajeyobangla.live/?s=alerts) · [48h District Weather](https://aparajeyobangla.live/?s=weather) · [Food Discovery](https://aparajeyobangla.live/?lens=food) · [Travel Discovery](https://aparajeyobangla.live/?lens=travel)

---

## Features

| Feature | Status | What It Does |
|---|---|---|
| **News & Developing Events Overlay (`overlay=news`)** | **Live** | Powered by the companion [Aparajeyo News Engine](https://github.com/Santosh-Redemption/news) (over `100` Bangladeshi outlets across international, national, and local scopes) with 24-hour BST timeline scrubbing, an equal-weight Corroboration Index (`0–100`), inline `[Outlet]` citations, multi-day Developing Event timelines, and real-time SSE updates. |
| **Official Public-Safety Alerts Overlay (`overlay=alerts`)** | **Live** | Real-time weather, seismic, agricultural, cyber, traffic, fact-check, and incident alerts sourced from BMD, USGS, BAMIS, CIRT, DMP, Rumor Scanner, Dismislab, and FactWatch, featuring severity/category filters, alert banners, and instant SSE notifications. |
| **Interactive 64-District Vector Map (`/`)** | **Live** | Full-screen MapLibre GL v6 map with authentic 64-district GeoJSON boundaries, Bangla-first (`bn`/`en`) switching, dark and light themes, district intelligence panels, geolocation controls, and shareable URL deep links. |
| **Hourly Weather Overlay (`overlay=weather`)** | **Live** | 48-hour Open-Meteo forecasts across all 64 districts with BMD rainfall tiers, 6-tier feels-like comfort choropleths, and a 60fps 24-hour BST time scrubber. |
| **Ora (`অরা`) — Bilingual AI Companion** | **Live** | Animated Royal Bengal Tiger assistant (`TigerCompanion` + streaming `ChatPanel`) offering grounded, citation-backed Bangla, English, and Banglish Q&A across news, alerts, and food, streaming answers over SSE with clickable map deep links. |
| **Food Discovery Overlay (`overlay=food`)** | **Live** | Hyper-local Bangladesh dining discovery aggregating OpenStreetMap, Overture Maps, Foursquare OS Places, AllThePlaces, and local restaurant chains (`Kacchi Bhai`, `Sultan's Dine`, `North End`, `Mr. Baker`, `Tasty Treat`) with full-text search, district rankings (`most_popular`, `most_viewed`, `top_rated`), curated video embeds, licensed photo galleries, view tracking, community threads, and moderated guest ratings & reviews. |
| **Editorial Showcase (`/home`) & Live Docs Portal (`/docs`)** | **Live** | 3D Three.js Bangladesh showcase on `/home` and an interactive documentation, pitch deck, and role-based CMS portal on `/docs`. |
| **Travel Discovery (`lens=travel`)** | **Live** | Destination discovery across Bangladesh with geospatial pins, Wikimedia photo galleries, curated YouTube vlogger embeds, and district travel intelligence. |
| **Flood, AQI & Community UGC** | **In Development** | Open-Meteo flood and air quality forecasts, self-hosted Bangladesh vector tiles, expanded Ora domains, and community photo contributions. |

---

## Architecture

```mermaid
flowchart LR
  subgraph Sources["External & Upstream Data"]
    GEO["OSM + Overture + Foursquare + AllThePlaces + BD Chains"]
    WIKI["Wikimedia Commons & Wikidata"]
    YT["YouTube Data API v3 (1-unit/call)"]
    OM["Open-Meteo /v1/forecast (CC BY 4.0)"]
    NEWS["Aparajeyo News & Alerts API (Azure + Cloudflare CDN)"]
  end

  subgraph Workers["Python 3.12 Workers (uv & Hatchet)"]
    FW["Food Workers (import, photo sync, YT index, video match, cache warm)"]
    TW["Travel Workers (import, photo sync/purge, YT index, video match)"]
    WW["Weather Worker (weather-sync / 3h Hatchet cron)"]
  end

  subgraph DataPlane["Data, Media & Editorial Plane"]
    PG[("PostgreSQL 17 + PostGIS 3.5 (RBAC)")]
    VK[("Valkey 8.1 (Cache & Rate Limits)")]
    S3[("Garage S3 v1.0.1 (Media Buckets)")]
    IMG["imgproxy v4 (HMAC-SHA256 Signed URLs)"]
    DIR["Directus 11.17.4 CMS"]
    SB[("Supabase (Chatbot Ledger & Metrics)")]
  end

  subgraph APIs["Hono / Bun Services"]
    FAPI["Food API (:8002 public / :8003 internal)"]
    WAPI["Weather API (:8004)"]
    TAPI["Travel API (:8004 public / :8005 internal)"]
    CAPI["Ora Chat Service (:8003 SSE + Gemini/Groq)"]
  end

  subgraph Web["Next.js 16.4 Web App (Vercel)"]
    UI["Map ('/' MapLibre GL v6) · Showcase ('/home' Three.js) · Docs ('/docs')"]
    ORA["Ora Tiger Companion & Grounded ChatPanel"]
  end

  GEO --> FW --> PG
  GEO --> TW --> PG
  WIKI --> FW & TW --> S3
  FW & TW --> PG
  YT --> FW & TW --> PG
  OM --> WW --> PG
  FW -->|"INCR food:epoch"| VK
  WW -->|"INCR weather:epoch"| VK
  TW -->|"INCR travel:epoch"| VK
  PG --> FAPI & WAPI & TAPI
  VK <--> FAPI & WAPI & TAPI & CAPI
  S3 --> IMG
  DIR <--> PG
  DIR -->|"Cache Invalidate"| FAPI & TAPI
  SB <--> CAPI
  FAPI & NEWS --> CAPI
  FAPI & WAPI & NEWS --> UI
  CAPI -->|"POST /api/v1/chat SSE"| ORA
  IMG --> UI
```

### Architecture Highlights

- **Modular Vertical Services:** Each domain (`food`, `weather`, `travel`, `chatbot`, `news`, `docs`) exposes clean barrel exports and typed HTTP/SSE APIs so UI components and backends evolve independently.
- **Epoch-Versioned Caching & Tile Snapping:** `Valkey 8.1` caches responses keyed by dataset version and monotonic epoch counters (`food:epoch`, `weather:epoch`, `travel:epoch`); `bbox` queries snap outward to z12 Web Mercator tiles to bound cache key cardinality.
- **Least-Privilege PostGIS RBAC:** Separate PostgreSQL roles isolate schema ownership, read-only/UGC API access, offline worker writes, and column-scoped Directus editorial overrides without `DELETE` permissions.
- **Zero-Hotlink Media Pipeline:** Wikimedia Commons images (`CC0`, `Public Domain`, `CC-BY`, `CC-BY-SA`) are mirrored to **Garage S3** and served exclusively via HMAC-SHA256-signed **imgproxy v4** URLs.
- **Grounded Citation-Verified AI (`Ora`):** The query planner never accesses raw documents, the response composer writes strictly from server-assembled numbered sources with zero tools, and `CitationGuard` deterministically validates every `[n]` marker before display.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js 16.4 (App Router, Turbopack), React 19.3, TypeScript 5, Tailwind CSS 4, MapLibre GL JS v6, Three.js, Motion, GSAP (`gsap`, `@gsap/react`), Zustand, Lucide Icons |
| **Backend APIs** | Bun 1.4.4, Hono 4.13 (`hc` typed RPC), Zod 4.6, `@hono/zod-validator`, `postgres`, `ioredis`, `thamen-bhai` (Bangla/Banglish/English review moderation) |
| **AI & NLP** | Google Gemini (`gemini-3.5-flash-lite`) primary + Groq (`openai/gpt-oss-20b` / `openai/gpt-oss-120b`) fallback for Ora; `BAAI/bge-m3` + LLM synthesis in the companion News Engine |
| **Data & Media Plane** | PostgreSQL 17, PostGIS 3.5, Valkey 8.1, Garage S3 v1.0.1, imgproxy v4, Directus 11.17.4, `dbmate`, Supabase |
| **Data Workers** | Python 3.12 (`uv`, `hatchling`), Hatchet workflows, `osm2pgsql`, DuckDB/PyArrow (`overturemaps`), Shapely, Foursquare OS Places, AllThePlaces, `csebuetnlp/normalizer`, `ruff`, `mypy --strict` |
| **Deployment & Testing** | Vercel, Render (`Dockerfile.weather`, `render.yaml`), Azure + Cloudflare CDN (News Engine), OpenTelemetry → SigNoz, Sentry, Vitest, Bun Test, Pytest, Playwright (`@axe-core/playwright`), Testcontainers, k6, Gitleaks |

---

## Repository Structure

<details>
<summary>View repository structure</summary>

```text
aparajeyo-bangla/
├── .github/workflows/
│   ├── chatbot.yml               # Ora server + container memory-budget + UI + compliance + DB keepalive
│   ├── food.yml                  # Food API, Docker Compose, Directus, Python workers, compliance & k6 load tests
│   ├── travel.yml                # Travel API, guardrails, Python workers + golden benchmark & container integration
│   └── weather.yml               # Weather API, workers & compliance checks
├── Dockerfile.weather            # Standalone Docker build for the Weather Hono/Bun API
├── render.yaml                   # Render service manifest for aparajeyo-weather-api (:8004)
├── .env.example                  # Frontend & local service environment template
├── public/
│   ├── data/                     # Authentic 64-district GeoJSON (bangladesh-districts.geojson)
│   └── maplibre/                 # Turbopack-safe MapLibre GL worker bundles (auto-copied)
├── scripts/
│   ├── copy-maplibre-worker.mjs  # Copies MapLibre worker assets on postinstall/predev/prebuild
│   ├── dev-with-weather.mjs      # Runs Next.js dev server and Weather API together (`bun run dev:all`)
│   ├── build-authentic-geojson.mjs
│   ├── update-mock-districts.mjs
│   ├── validate-food-mocks.mjs
│   └── validate-food-live.mjs
└── src/
    ├── app/
    │   ├── page.tsx              # '/' — 64-district interactive geospatial map
    │   ├── home/page.tsx         # '/home' — 3D editorial showcase
    │   ├── docs/page.tsx         # '/docs' — Live documentation, pitch deck & CMS portal
    │   └── api/docs/             # Docs CMS endpoints (GET, live, auth, access, content, publish)
    ├── components/
    │   ├── MapShell.tsx          # Map layout, theme/language orchestration, deep-linking & Ora dock
    │   ├── companion/            # TigerCompanion (GSAP Royal Bengal Tiger Ora) & CompanionDock
    │   ├── docs/                 # DocsPortalClient, PitchDeckSection, MermaidDiagram, AdminDocsDrawer, TeamGrid
    │   ├── drawer/               # DistrictPanelV2, PlacePanelV2, FoodReviewsSection, AlertDetailDrawer, DevelopingEventDrawer, NewsPinDrawer, NewsAggregatorTab, WeatherTab
    │   ├── home/                 # HeroCivicCanvas (Three.js), PlatformLensesSection, CivicCalibrationSection, SignalContinuitySection, DivisionExplorer
    │   ├── hud/                  # MapHudV2, SearchComboboxV2, LensDock, AlertsFilterStripV2, FoodFilterStripV2, WeatherFilterStripV2, AlertBell, CriticalAlertBanner, DevelopingEventBanner, NationalNewsBanner, LayersMenu, MapKeyV2
    │   ├── map/                  # BangladeshMap, layers/*, hooks/*, BstTimeBar, NewsTimeBar, WeatherTimeBar, DevelopingEventStepper, FoodRankedList, MapControls
    │   └── shared/               # AparajeyoWordmark, TactileToggles
    ├── config/                   # Source availability configuration
    ├── data/                     # Local sample datasets for offline development
    ├── lib/                      # Geospatial helpers, URL state serialization, citation formatting & utilities
    ├── services/                 # Typed API clients (dataService, foodClient, newsClient, weatherClient)
    ├── store/useMapStore.ts      # Zustand global UI, lens, filter & overlay state
    ├── styles/mapTokens.ts       # Shared map styling tokens
    └── features/
        ├── chatbot/              # Ora RAG AI Chatbot (schemas, UI, Hono+Bun server :8003, evals)
        ├── docs/                 # Live /docs portal store, access control, live snapshot & pitch deck data
        ├── food/                 # Food discovery vertical (API :8002/:8003, PostGIS migrations, Directus, workers, perf)
        ├── map/                  # Declarative overlay registry
        ├── news/                 # News & Official Alerts client SDK + SSE stream + BST helpers
        ├── travel/               # Travel discovery vertical (API :8004/:8005, PostGIS migrations, Python workers)
        └── weather/              # Weather vertical (API :8004, PostGIS migrations, Open-Meteo Python workers)
```

</details>

---

## Getting Started

### Prerequisites

- **[Bun](https://bun.sh/) `1.4.4+`** (package manager & Hono API runtime)
- **Node.js `20+`** (Next.js tooling & worker-copy scripts)
- **Docker & Docker Compose** *(for local PostGIS, Valkey, Garage S3, imgproxy, and Directus stacks)*
- **Python `3.12+` & [`uv`](https://docs.astral.sh/uv/)** *(for running Food, Weather, or Travel data workers)*

### 1. Run the Frontend

```bash
bun install
bun run dev        # Starts http://localhost:3000 (auto-copies MapLibre worker assets)
# or run Next.js + Weather API together:
bun run dev:all
```

Copy [`.env.example`](.env.example) to `.env.local` to connect live or local backend services:

```bash
NEXT_PUBLIC_NEWS_API_BASE_URL=https://api.aparajeyobangla.live      # or http://localhost:8000 locally
NEXT_PUBLIC_NEWS_PORTAL_BASE_URL=https://news.aparajeyobangla.live  # or http://localhost:3001 locally
NEXT_PUBLIC_FOOD_API_BASE_URL=http://127.0.0.1:8002
NEXT_PUBLIC_CHAT_API_BASE_URL=http://localhost:8003
NEXT_PUBLIC_WEATHER_API_BASE_URL=http://127.0.0.1:8004

# /docs Admin & Super Admin CMS keys. All three are required in production, where a missing one
# turns sign-in off. Local development has built-in defaults.
# DOCS_SUPER_ADMIN_KEY=
# DOCS_ADMIN_KEY=
# DOCS_SESSION_SECRET=
```

Full frontend verification pipeline:

```bash
bun run typecheck  # TypeScript check (tsc --noEmit)
bun run lint       # ESLint
bun run test:unit  # Unit tests (bun test tests/unit)
bun run build      # Production Next.js build
bun run test:e2e   # Playwright Chromium smoke & accessibility suite
bun run verify     # Full pipeline: typecheck → lint → test:unit → build → test:e2e
```

### 2. Optional Local Backend Stacks

- **Food API (`:8002` public / `:8003` internal)** — see [`src/features/food/.env.example`](src/features/food/.env.example):
  ```bash
  cd src/features/food
  bun install
  bun run dev:up     # Boots Postgres/PostGIS, Valkey, Garage S3, imgproxy & Directus
  bun run dev        # Starts Hono Food API on http://127.0.0.1:8002
  ```
- **Weather API (`:8004`)** — see [`src/features/weather/.env.example`](src/features/weather/.env.example):
  ```bash
  cd src/features/weather
  docker compose up -d --wait
  psql "$DATABASE_URL" -f db/migrations/0001_weather_tables.sql
  cd workers && uv run weather-sync
  cd .. && bun run dev:api   # Starts Hono Weather API on http://127.0.0.1:8004 (or `bun run dev:weather` from root)
  ```
- **Ora Chatbot Service (`:8003` default)** — set `PORT` if running alongside Food's `:8003` internal listener:
  ```bash
  cd src/features/chatbot/server
  bun install
  bun run db:migrate && bun run dev
  ```
- **Travel API (`:8004` public / `:8005` internal)** — set `PORT` if running alongside Weather on `:8004`:
  ```bash
  cd src/features/travel
  docker compose -f docker-compose.test.yml up -d --wait
  bun run api/server.ts
  ```

---

## API Reference & Map Deep Links

### Food API (`:8002` Public / `:8003` Internal)

| Method & Path | Description |
|---|---|
| `GET /api/v1/pins?overlay=food` | Fetch food pins nationally (featured), by `district_id` (`^BD\d{4}$`), or by `bbox` (max `2.0°`, snapped to z12 tiles). Supports `category`, `has_video`, `sort` (`default` \| `most_popular` \| `most_viewed` \| `top_rated`), `limit`, weak `ETag`, and `Cache-Control`. |
| `GET /api/v1/pins/food/:id` | Full bilingual `FoodPinDetail` (cuisines, signed `320px`/`1280px` `imgproxy` photos with Wikimedia attribution, curated `youtube-nocookie.com` video embeds, multi-source attributions, `merged_into` redirects, `view_count`, and aggregate rating). |
| `POST /api/v1/pins/food/:id/view` | Fire-and-forget view beacon (`204 No Content`) feeding `view_count` badges and popularity sorting. |
| `GET /api/v1/pins/food/:id/reviews` | Paginated approved guest reviews (`limit`, `offset`), newest first. |
| `POST /api/v1/pins/food/:id/reviews` | Create or update a guest review (`1–5` rating, optional author name & comment) with per-device `reviewer_token`, rate limiting, and `thamen-bhai` moderation. |
| `GET /api/v1/food/search` | Relevance-ranked Food search by text query `q`, `district_id`, `category`, `cuisine`, and `sort`. |
| `GET /api/v1/food/licenses` | Source license catalog and Foursquare OS Places `NOTICE` metadata. |
| `GET /api/v1/food/health` | Health check (`200` with `cache: ok\|degraded`, or `503` if PostgreSQL is unreachable). |
| `POST /internal/v1/cache/invalidate` | Internal-only (`:8003`, Bearer token) endpoint incrementing `food:epoch` on Directus editorial updates. |

### News, Developing Events & Official Alerts API (`https://api.aparajeyobangla.live`)

| Method & Path | Description |
|---|---|
| `GET /api/v1/pins?overlay=news&date=YYYY-MM-DD&mode=day_slice` | Full-day localized `NewsDaySliceFeatureCollection` (`Asia/Dhaka` BST with 2h lookback buffer) for GPU Time-Bar scrubbing and district counts. Supports `ETag` / `304`. |
| `GET /api/v1/pins/news/:id` | Full bilingual `NewsPinDetail` with inline `[Outlet]` citations, `corroboration_index` (`0–100`), `coverage_breakdown`, `fact_attributions`, locality/evidence fields, `portal_url`, and transparent `cluster_merges` redirects. |
| `GET /api/v1/news/clusters` | Paginated cluster feed & `National` stories rendered in `NationalNewsBanner` (supports `precision`, `min_corroboration`, `local_only`, and full-text `q`). |
| `GET /api/v1/news/search` | Bounded multi-day (max 30 BST days) 3-way SQL RRF search (`q` + `q_alt`, `X-Query-Time`) powering Ora RAG retrieval. |
| `GET /api/v1/news/events` & `/api/v1/news/events/:id` | Multi-day Developing Events ledger (`spotlight_event`, `other_active_events`, `recent_events`) and chronological `developments[]` timeline. |
| `GET /api/v1/pins?overlay=alerts&mode=day_slice` | GeoJSON `AlertOverlayFeatureCollection` (`pin_type: "alert"`) of active localized official & news-derived alerts. |
| `GET /api/v1/alerts` & `/api/v1/alerts/:id` | Paginated active alerts (including `National` alerts plotted via golden-angle spiral anchors) and full `AlertDetail` payloads. |
| `GET /api/v1/events/stream?channels=...` | Real-time SSE stream (`news:breaking`, `events:developing`, `alerts:high`, `alerts:all`, `district:{PCODE}`) with `Last-Event-ID` replay. |

### Weather, Ora Chatbot, Travel & Docs CMS Endpoints

| Service | Key Endpoints |
|---|---|
| **Weather API (`:8004`)** | `GET /api/v1/weather/overlay` (64-district summaries + 24h BST tuples, weak `ETag` / `304`), `GET /api/v1/weather/districts/:pcode` (48h hourly series + Rain/Comfort verdicts), `GET /api/v1/weather/health` |
| **Ora Chatbot API (`:8003`)** | `POST /api/v1/chat` (SSE over `fetch`: `status`, `sources`, `delta`, `replace`, `done`, `error`), `GET /health` |
| **Travel API (`:8004` / `:8005`)** | `GET /api/v1/pins?overlay=travel`, `GET /api/v1/pins/travel/:id`, `POST /api/v1/pins/travel/:id/view`, `GET /api/v1/travel/search`, `GET /api/v1/travel/health`, `POST /internal/v1/cache/invalidate` |
| **Docs Portal CMS (`/api/docs/*`)** | `GET /api/docs`, `GET /api/docs/live`, `GET/POST/DELETE /api/docs/auth`, `PATCH /api/docs/access`, `PUT /api/docs/content`, `POST /api/docs/publish` |

### Map URL Deep Links

`src/lib/mapUrlState.ts` serializes compact URL parameters (while keeping backward compatibility with legacy `overlay`, `pin`, `district`, and `view` links):

- `/?lens=food&fd=<ADM2_PCODE>&place=<uuid>` — Activate the Food lens, filter by district P-code, and open a Food place drawer.
- `/?lens=news&date=<YYYY-MM-DD>&time=<HH:mm>&d=<slug>&story=<uuid>` — Open the News lens at a BST date/time, focus a district, and open a News cluster drawer.
- `/?lens=news&event=<uuid>&eday=<YYYY-MM-DD>` — Focus a multi-day Developing Event timeline and stepper.
- `/?s=alerts&d=<slug>&alert=<uuid>` — Activate the Official Public-Safety Alerts toggle and open `AlertDetailDrawer`.
- `/?s=weather&metric=rain|temp&d=<slug>&hour=<HH>` — Activate the Weather choropleth (`rain` or `temp`), focus a district `WeatherTab`, and scrub to BST hour `HH` (`00`–`23`).
- `/?d=<slug>&ll=<lng>,<lat>&z=<zoom>` — Focus a specific district with explicit camera coordinates and zoom.

---

## Testing & CI

### Local Test Commands

```bash
# 1. Frontend & Map UI
bun run verify

# 2. Food API & Python Workers
cd src/features/food/api && bun run test && bun run test:types && bun run contract:check && bun run typecheck
cd ../workers && uv run ruff check . && uv run mypy --strict . && uv run pytest

# 3. Weather API & Python Workers
bun test src/features/weather
bash src/features/weather/scripts/compliance-grep.sh
cd src/features/weather/workers && uv run ruff check . && uv run mypy --strict . && uv run pytest

# 4. Ora Chatbot (Server + UI)
cd src/features/chatbot && bun run test:ui
cd server && bun run typecheck && bun run test:unit && bun run test:containers

# 5. Travel Vertical (API, Guardrails & Python Workers)
cd src/features/travel && bun run verify:slice
cd workers && uv run ruff check . && uv run mypy . && uv run pytest -m unit && uv run pytest -m golden
```

### Automated CI Pipelines

- [`.github/workflows/food.yml`](.github/workflows/food.yml) — Schema/type checks, PostGIS/Valkey API integration, Docker Compose + Directus RBAC, Python workers, compliance + `gitleaks`, and k6 load + stability runs.
- [`.github/workflows/weather.yml`](.github/workflows/weather.yml) — Type/schema parity, PostGIS/Valkey API integration, Python worker checks, and compliance + `gitleaks`.
- [`.github/workflows/chatbot.yml`](.github/workflows/chatbot.yml) — Server unit + memory-budgeted (`≤ 3.4 GiB` RSS) Testcontainers suite, `ChatPanel` UI tests, compliance/`gitleaks` checks, and daily `03:00 UTC` database keep-alive.
- [`.github/workflows/travel.yml`](.github/workflows/travel.yml) — Guardrails, API unit/HTTP/media tests, Python `ruff`/`mypy`/unit/golden benchmark, and live Docker PostGIS + Valkey + Garage S3 + `imgproxy` integration suite.

---

## Data & Engineering Standards

- **Zero Google Maps / Google Places:** Base POIs originate strictly from OpenStreetMap, Overture Maps, Foursquare OS Places (`Apache-2.0`), AllThePlaces (`CC0`), and verified direct Bangladeshi restaurant chain locators.
- **1-Unit YouTube Quota Discipline:** Offline workers use strictly `playlistItems.list` and `videos.list` (`1` quota unit/call, capped by a PostgreSQL daily quota ledger) with 25-day revalidation; frontend embeds use `youtube-nocookie.com`.
- **Free-License, Zero-Hotlink Media:** Only `CC0`, `Public Domain`, `CC-BY`, and `CC-BY-SA` Wikimedia Commons images are ingested, mirrored to Garage S3, and served via HMAC-signed `imgproxy` URLs.
- **ODbL Table Isolation:** ODbL-derived base tables never hold outbound foreign keys to YouTube or user-generated content tables.
- **Canonical Geographic Identifiers:** All geospatial joins use **UN OCHA HDX COD-AB v03** P-codes (`BDxxxx`).
- **Privacy-First AI:** Ora never stores raw user questions; visitor/IP rate-limit counters in Valkey use salted hashes.

---

## Contributing

Contributions from the community are welcome—whether you are improving Bangla/English localization, adding tests, fixing UI bugs, or expanding data pipelines.

1. **Discuss Large Changes First:** For major new features or schema changes, open a GitHub Issue describing the use case and proposed approach before opening a large pull request. For bugs, include clear reproduction steps, screenshots, and environment details.
2. **Fork & Branch Cleanly:** Fork the repository, create a focused branch (`feat/<topic>`, `fix/<topic>`, or `docs/<topic>`), and keep your edits scoped to the relevant module (`src/features/food`, `src/features/weather`, `src/features/chatbot`, `src/features/travel`, or Map UI components).
3. **Run Verification Locally:** Before submitting a PR, verify that formatting, types, tests, and compliance checks pass:
   ```bash
   bun run typecheck
   bun run lint
   bun run test:unit
   ```
   If you modify a backend or worker vertical, run its corresponding test suite (`bun test`, `ruff`, `mypy --strict`, `pytest`) as listed in [Testing & CI](#testing--ci).
4. **Respect Data & Licensing Guardrails:** Never introduce Google Maps/Places scraping, YouTube `search.list` calls, hotlinked third-party media, non-free photography, or hardcoded secrets/API keys.
5. **Submit a Clear Pull Request:** Reference any related issue, summarize what changed and why, attach before/after screenshots for UI updates, and confirm all CI workflows pass.

---

## AI & External Services Disclosure

- **Runtime AI Models:** Ora uses **Google Gemini (`gemini-3.5-flash-lite`)** primary with **Groq (`openai/gpt-oss-20b` / `openai/gpt-oss-120b`)** fallback in a stateless, citation-checked pipeline. The companion News Engine runs `BAAI/bge-m3` embeddings and multi-provider LLM synthesis. Food, Weather, and Travel APIs make zero runtime LLM calls (`thamen-bhai` handles Food review moderation; `csebuetnlp/normalizer` handles Bangla text normalization).
- **External Data APIs:** OpenStreetMap (Geofabrik), Overture Maps, Foursquare OS Places (`Apache-2.0`), AllThePlaces (`CC0`), curated Bangladeshi restaurant chain locators, Wikimedia Commons & Wikidata, YouTube Data API v3 (offline 1-unit workers), Open-Meteo `/v1/forecast` (`CC BY 4.0`, offline workers only), CARTO basemaps, and UN OCHA HDX COD-AB v03.
- **Development Assistance:** AI coding assistants—including **Google Antigravity (Gemini)** and **Claude Code**—assisted with implementation, test authoring, and documentation, with all outputs verified through automated tests and CI checks.

---

## License & Attributions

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

### Open Data & Third-Party Attributions

- **OpenStreetMap & Overture Maps:** Map and POI data © OpenStreetMap contributors ([ODbL 1.0](https://opendatacommons.org/licenses/odbl/)) and Overture Maps Foundation (CDLA-Permissive-2.0 / ODbL-derived subsets).
- **Foursquare OS Places & AllThePlaces:** Foursquare OS Places data under `Apache-2.0` (live `NOTICE` served at `GET /api/v1/food/licenses`); AllThePlaces feeds under `CC0`.
- **Wikimedia Commons:** Mirrored photography retains original creator attribution and free-culture licenses (`CC0`, `Public Domain`, `CC-BY`, `CC-BY-SA`).
- **Open-Meteo & Administrative Boundaries:** Weather forecasts powered by Open-Meteo (`CC BY 4.0`); administrative boundaries derived from UN OCHA HDX COD-AB v03 (Bangladesh) and BBS P-codes.
- **Open-Source Infrastructure:** Standardized on **Valkey** (BSD-3), **Garage S3** (AGPL-3.0), **imgproxy**, **Directus**, and **PostgreSQL / PostGIS**.
